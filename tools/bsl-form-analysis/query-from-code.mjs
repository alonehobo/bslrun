// The value a variable holds at a line of a module, computed by the analysis
// without a form: the text of a query a method assembles in code (the editor's
// «Собрать запрос по коду»). What the analysis cannot decide — a condition, a
// functional option, a call — comes back as a question; the answers go in as a
// data set (conditions, calls) and the method runs again.
import { mapFields } from './bsl-map-order.mjs';
import { FormAnalyzer, BslException, PARAM_QUESTION, DIALOG_QUESTION, LOOP_QUESTION, ProbeTaken, MemoryBudgetExceeded, TimeExceeded, DepthExceeded, QUIET_OWNER, show, cloneValue, columnItems } from './form-interpreter.mjs';
import { answerValue, numberText, dateText, mockKey } from './mocks.mjs';
import { exprText } from './bsl-parser.mjs';
import { COLLECTIONS, FORM_KINDS } from './config-index.mjs';
import { stopPlan, statementAtStop } from './debug-stop.mjs';
import { evaluateCompiled } from './bsl-compiled.mjs';
import { bspIntrinsic } from './bsp-adapter.mjs';
import { inspectionPack } from './value-inspection.mjs';

const STEPS = 1_000_000;
const FEW_CONDITIONS = 8;
const SETTLED = new Set(['str', 'num', 'date', 'bool', 'undef', 'null', 'type']);
export { PARAM_QUESTION, DIALOG_QUESTION };
const OBJECT_MODULES = { managermodule: 'manager', objectmodule: 'object', recordsetmodule: 'object', valuemanagermodule: 'object' };

// rel: the module's path in the dump, '/' separated. null for a module the
// analysis does not know (a command module, a session module).
export function moduleOf(index, rel) {
  const p = String(rel).replace(/\\/g, '/');
  let m = /^CommonModules\/([^/]+)\/Ext\/Module\.bsl$/i.exec(p);
  if (m) return index.commonModule(m[1]);
  m = /^CommonForms\/([^/]+)\/Ext\/Form\/Module\.bsl$/i.exec(p);
  if (m) return index.formModule('ОбщаяФорма.' + m[1]);
  m = /^(\w+)\/([^/]+)\/Forms\/([^/]+)\/Ext\/Form\/Module\.bsl$/i.exec(p);
  if (m) {
    const kind = Object.keys(FORM_KINDS).find((k) => FORM_KINDS[k] === m[1] && /[а-я]/.test(k));
    return kind ? index.formModule(kind + '.' + m[2] + '.Форма.' + m[3]) : null;
  }
  m = /^(\w+)\/([^/]+)\/Ext\/(\w+)\.bsl$/i.exec(p);
  const kind = m && OBJECT_MODULES[m[3].toLowerCase()];
  if (!kind || !COLLECTIONS[m[1].toLowerCase()]) return null;
  if (kind === 'manager') return index.managerModule(m[1], m[2]);
  return index.merged('obj:' + m[1] + '/' + m[2].toLowerCase(), 'object', m[1] + '.' + m[2] + '.' + m[3], p);
}

// job: { rel, owner ('' — the configuration, else an extension's name), line,
//        variable ('' — the method's result), expression (a text of the line:
//        its value where it is computed, instead of a variable's),
//        mocks: { conditions, values }, maxKept (the analyzer's limit of the
//        values its forks keep, else its default) }
// -> { method, variable, expression, found, kind, text (a string's value),
//      display (the value as the user reads it), shown,
//      conditions: [text] (of the method), otherConditions: [text] (of the calls),
//      values: [expression text] (the value is computed from), otherValues: [text]
//      (other texts of the method, calls the analysis did not follow),
//      valueKinds: { text: 'text' | 'num' | 'date' | 'any' }, variables (range),
//      dialogs: [{ question (the key of the answer in mocks.values), text, title,
//        variants: [{ value, text }], default, own }] — the questions of the code
//        to the user (Вопрос, ВопросАсинх, ПоказатьВопрос): the button pressed,
//      errors (of the platform, see FormAnalyzer.fail), notes, error }
// check: the check of code (checkModule) — a question to the user has no answer:
// both branches of it run.
// Staged: what the value needs and the code gives is not asked. A parameter of
// the method is taken from its calls in the module (the same value at each), and
// the method runs again with it; resolved: [{ question, from, display }] tells.
export function evaluateAt(index, job) {
  if (job.debugStop && job.debugStop.only) return directAtStop(index, job);
  let r = reachPath(index, job);
  if (!r.found && !r.error && !job.range && !job.check) r = raiseLoops(index, job) || r;
  // No answer reaches the line: code after a Возврат that always runs. Its
  // value is computed as if the run went on; the result says so (deadAfter).
  if (!r.found && !r.error && !job.range && !job.check) {
    // One run first: no Возврат passed on the way, no other answers would pass one.
    const quick = evaluateOnce(index, { ...job, pastReturns: true });
    const past = quick.passedReturns.length && !quick.found ? reachPath(index, { ...job, pastReturns: true }) : quick;
    if (past.found && past.passedReturns.length) r = { ...past, deadAfter: past.passedReturns[past.passedReturns.length - 1] };
  }
  return job.range || job.check || job.allQuestions ? r : settle(r);
}

// evaluateAt for the user's «Вычислить значение»: where the analysis cut a long loop, a heavy or a
// deep call, once more with the limits of a run of the code; its result is taken when it got through.
const FULL_RUN = { full: true, maxSteps: 5_000_000, maxDepth: 300, maxKept: 100_000_000 };
export function evaluateFully(index, job) {
  const r = evaluateAt(index, job);
  if (job.budget || !(r.incomplete || r.cut) || (r.found && !r.error && r.kind !== 'unknown' && !r.partial && !job.range)) return r;
  const full = evaluateAt(index, { ...job, budget: FULL_RUN });
  return full.error || (!full.found && r.found) ? r : full;
}

// A value the analysis knows with no value asked: the conditions left are of
// the path only, the line reached either way — nothing to ask. A structure or
// an array with an unknown part (a field set on two branches) is not known.
function settle(r) {
  return r.found && r.kind !== 'unknown' && !r.partial && !r.error && !r.values.length && !r.otherValues.length && !(r.dialogs || []).length && !(r.paramSites || []).length
    ? { ...r, conditions: [], otherConditions: [] } : r;
}

// Not reached in the rounds answered: a line reached on a later round only
// (Родитель set on the first one, used on the next). Each answered loop is given
// one round more (up to 3); the result says which (raisedLoops).
function raiseLoops(index, job) {
  const values = (job.mocks && job.mocks.values) || {};
  const loops = Object.keys(values).filter((k) => k.startsWith(LOOP_QUESTION) && [1, 2].includes(Number(values[k])));
  for (const k of loops.slice(0, 4)) {
    const n = Number(values[k]) + 1;
    const r = reachPath(index, { ...job, mocks: { ...job.mocks, values: { ...values, [k]: n } } });
    if (r.found) return { ...r, raisedLoops: { [k]: n } };
  }
  return null;
}

// The conditions of the Если branches a line is written in (text -> answer):
// Истина of the branch's own, Ложь of the branches before it. Empty when no
// statement of the method is at the line. A variable (Если Флаг, Если Не Флаг)
// is asked by what it holds (condKey), not by its name: left out.
function enclosingWays(parsed, body, line) {
  const out = new Map();
  const bare = (n) => { while (n && n.t === 'paren') n = n.e; if (n && n.t === 'un' && n.op === 'not') { n = n.e; while (n && n.t === 'paren') n = n.e; } return !n || n.t === 'id'; };
  const condText = (n) => { while (n && n.t === 'paren') n = n.e; return exprText(parsed, n); };
  const put = (n, way) => { if (!bare(n)) out.set(condText(n), way); };
  const within = (stmts) => (stmts || []).some((st) => st && (st.line === line || blocksOf(st).some(within)));
  const walk = (stmts) => {
    for (const st of stmts || []) {
      if (!st) continue;
      if (st.t === 'if') {
        const i = st.branches.findIndex((br) => within(br.body));
        const upTo = i < 0 ? (within(st.elseBody) ? st.branches.length : -1) : i;
        if (upTo >= 0) {
          st.branches.slice(0, upTo).forEach((br) => put(br.cond, false));
          if (i >= 0) put(st.branches[i].cond, true);
          walk(i >= 0 ? st.branches[i].body : st.elseBody);
          return;
        }
      } else if (blocksOf(st).some(within)) { blocksOf(st).forEach(walk); return; }
    }
  };
  walk(body);
  return out;
}
const blocksOf = (st) => st.t === 'if' ? [...st.branches.map((br) => br.body), st.elseBody || []] : Object.values(st).filter((v) => Array.isArray(v) && v.length && v[0] && typeof v[0] === 'object' && 'line' in v[0] && typeof v[0].t === 'string');

function reachPath(index, job) {
  // The branches the line is written in: their conditions are answered before
  // the run (the line is reached only so), which then forks less and needs no
  // second run; those the run went by are told as reachedBy.
  const pre = {};
  if (!job.range && !job.check) {
    const { parsed, method } = locate(index, job);
    const known = (job.mocks && job.mocks.conditions) || {};
    for (const [c, way] of enclosingWays(parsed, method.body, job.line)) if (!(c in known)) pre[c] = way;
  }
  const fixed = Object.keys(pre);
  const asked = fixed.length ? { ...job, mocks: { ...(job.mocks || {}), conditions: { ...((job.mocks && job.mocks.conditions) || {}), ...pre } }, fixed: new Set(fixed) } : job;
  const r0 = reachLine(index, asked);
  const preReached = fixed.length && r0.found ? (r0.answered || []).filter((c) => c in pre && !(r0.reachedBy || []).some((x) => x.condition === c)).map((c) => ({ condition: c, answer: pre[c] })) : [];
  const r = preReached.length ? { ...r0, reachedBy: [...preReached, ...(r0.reachedBy || [])] } : r0;
  job = asked;
  if (job.range || job.check || !r.found || !r.conditions.length) return r;
  // A condition one answer of which never reaches the line only decides
  // whether it is reached: it is not asked, its other answer is taken.
  const given = (job.mocks && job.mocks.conditions) || {};
  const reached = [...(r.reachedBy || [])];
  const conditions = { ...given };
  // Only a condition of the path the line was reached on: the other answer is tried.
  for (const c of r.conditions) {
    if (c in given) continue;
    const way = r.path.includes(c) ? true : r.path.includes('НЕ (' + c + ')') ? false : null;
    if (way === null) continue;
    if (!evaluateOnce(index, { ...job, mocks: { ...job.mocks, conditions: { ...conditions, [c]: !way } } }).found) {
      conditions[c] = way;
      reached.push({ condition: c, answer: way });
    }
  }
  if (reached.length === (r.reachedBy || []).length) return r;
  const next = evaluateWithParams(index, { ...job, mocks: { ...job.mocks, conditions } });
  return next.found ? { ...next, reachedBy: reached } : r;
}

// The value at the line; answers that lead away from it are turned (reachedBy:
// the answers taken instead), the run with them is the result.
function reachLine(index, job) {
  const r = evaluateWithParams(index, job);
  if (r.found || r.error || job.range || job.check) return r;
  if (!r.answered.some((k) => !(job.fixed && job.fixed.has(k)))) return reachUnanswered(index, job, r);
  // The answers lead away from the line: the ones whose other answers reach it.
  // The latest answer the run went by is turned first (an earlier one may only
  // lead to it), the run repeated; then turns the line is reached without are undone.
  const given = job.mocks.conditions;
  const reaches = (turned) => {
    const conditions = { ...given };
    for (const k of turned) conditions[k] = !given[k];
    return evaluateOnce(index, { ...job, mocks: { ...job.mocks, conditions } });
  };
  let turned = [];
  let run = r;
  // One wrong answer among right ones (an earlier condition that makes a later
  // one false): turning it alone, latest first, keeps the right ones.
  for (const k of [...r.answered].reverse().filter((k) => !(job.fixed && job.fixed.has(k))).slice(0, 8)) {
    run = reaches([k]);
    if (run.found) { turned = [k]; break; }
    if (run.error) { run = r; break; }
  }
  if (!run.found) run = r;
  for (let i = 0; i < 6 && !run.found; i++) {
    const next = [...run.answered].reverse().find((k) => !turned.includes(k) && !(job.fixed && job.fixed.has(k)));
    if (next === undefined || run.error) return r;
    turned.push(next);
    run = reaches(turned);
  }
  if (!run.found) return r;
  for (const k of [...turned]) if (turned.length > 1 && reaches(turned.filter((x) => x !== k)).found) turned = turned.filter((x) => x !== k);
  const conditions = { ...given };
  for (const k of turned) conditions[k] = !given[k];
  const next = evaluateWithParams(index, { ...job, mocks: { ...job.mocks, conditions } });
  return next.found ? { ...next, reachedBy: turned.map((condition) => ({ condition, answer: !given[condition] })) } : r;
}

// Not reached with no answer turning it away: a condition not known yet or a
// loop over a collection not known (run 0 times unless answered) decides it.
// Each is tried (a condition both ways, a loop once), up to three in turn.
function reachUnanswered(index, job, r) {
  const mocks = { conditions: { ...((job.mocks && job.mocks.conditions) || {}) }, values: { ...((job.mocks && job.mocks.values) || {}) } };
  const taken = [];
  let run = r;
  // At most 10 runs: each is a whole run of the method (seconds in a big module).
  let runs = 0;
  for (let step = 0; step < 3 && !run.found && !run.error && runs < 10; step++) {
    const tries = [];
    for (const c of run.conditions.slice(0, 8)) if (!(c in mocks.conditions)) tries.push([c, true], [c, false]);
    for (const l of run.loops.slice(0, 4)) if (!(l in mocks.values)) tries.push([l, 1]);
    let next = null;
    for (const [q, a] of tries) {
      if (++runs > 10) break;
      const m = q.startsWith(LOOP_QUESTION) ? { ...mocks, values: { ...mocks.values, [q]: a } } : { ...mocks, conditions: { ...mocks.conditions, [q]: a } };
      const x = evaluateOnce(index, { ...job, mocks: m });
      if (x.found || (!next && x.loops.length + x.conditions.length > run.loops.length + run.conditions.length)) next = { q, a, m, x };
      if (x.found) break;
    }
    if (!next) break;
    taken.push({ condition: next.q, answer: next.a });
    Object.assign(mocks, next.m);
    run = next.x;
  }
  if (!run.found) return r;
  const out = evaluateWithParams(index, { ...job, mocks });
  return out.found ? { ...out, reachedBy: taken } : r;
}

function evaluateWithParams(index, job) {
  const first = evaluateOnce(index, job);
  if (job.range || job.check) return first;
  const { parsed, method } = locate(index, job);
  // A parameter asked for its value or read by a condition asked.
  const asked = [...first.values, ...first.otherValues, ...first.conditions, ...first.otherConditions];
  const word = (q, name) => new RegExp('(^|[^0-9A-Za-z_А-яЁё.])' + name + '($|[^0-9A-Za-z_А-яЁё])', 'i').test(q);
  const params = method.params.filter((p) => asked.some((q) => q === PARAM_QUESTION + p.name || (!q.startsWith(PARAM_QUESTION) && word(q, p.name)))).map((p) => PARAM_QUESTION + p.name);
  if (!params.length) return first;
  const inputs = new Map();
  const resolved = [];
  const paramSites = [];
  // The call the user picked for a parameter (mocks.sites: { question: line }).
  const chosen = (job.mocks && job.mocks.sites) || {};
  for (const question of params) {
    const name = question.slice(PARAM_QUESTION.length).toLowerCase();
    const i = method.params.findIndex((p) => p.lname === name);
    if (i < 0) continue;
    const pick = chosen[question] ? Number(chosen[question]) : 0;
    if (pick) {
      const one = paramFromCalls(index, job, parsed, method, i, pick);
      const all = paramFromCalls(index, job, parsed, method, i);
      if (one.value) { inputs.set(name, one.value); resolved.push({ question, from: one.from, display: one.display, chosen: true }); }
      paramSites.push({ question, sites: all.sites.length ? all.sites : all.all || [] });
      continue;
    }
    const found = paramFromCalls(index, job, parsed, method, i);
    // An exported method is called from other modules too: its calls here are offered, not taken.
    if (found.value && !method.exported) { inputs.set(name, found.value); resolved.push({ question, from: found.from, display: found.display }); } else if (found.sites.length) paramSites.push({ question, sites: found.sites });
  }
  if (!inputs.size) return paramSites.length ? { ...first, paramSites } : first;
  const second = evaluateOnce(index, { ...job, inputs });
  // Taken only when it is no worse: the value found, known or fewer questions.
  const count = (r) => r.conditions.length + r.otherConditions.length + r.values.length + r.otherValues.length;
  const unknownOf = (r) => r.kind === 'unknown';
  const better = second.found && !second.error && (!first.found || !!first.error || (unknownOf(first) && !unknownOf(second)) || (unknownOf(first) === unknownOf(second) && count(second) <= count(first)));
  if (!better && !(second.found && resolved.some((x) => x.chosen))) return paramSites.length ? { ...first, paramSites } : first;
  return { ...second, resolved, ...(paramSites.length ? { paramSites } : {}) };
}

// The calls of the method in its module: the value of the parameter each gives.
// One value at every call is the parameter's; several are told (sites).
const argValues = new WeakMap(); // parsed module -> argument key -> { value, display } | null

function paramFromCalls(index, job, parsed, method, i, pick = 0) {
  const calls = [];
  for (const m of new Set(parsed.methods.values())) {
    walkNodes(m.body, (n) => { if (n.t === 'call' && n.callee && n.callee.t === 'id' && n.callee.lname === method.lname) calls.push({ m, n }); });
  }
  const sites = [];
  const param = method.params[i];
  for (const { m, n } of pick ? calls.filter((x) => x.n.line === pick) : calls.slice(0, 6)) {
    const arg = n.args ? n.args[i] : null;
    let value = null;
    let display = '';
    if (!arg || arg.t === 'omitted') {
      if (!param.def) continue;
      value = param.def.t === 'lit' ? param.def.v : null;
    } else if (arg.t === 'lit') value = arg.v;
    else {
      // An argument's value at its call depends on no answer: computed once per
      // parsed module (each run of the caller takes seconds; the worker keeps the
      // module while its file is unchanged — a change in a module it calls is not seen).
      let memo = argValues.get(parsed);
      if (!memo) argValues.set(parsed, (memo = new Map()));
      const key = (arg.line || n.line) + '|' + exprText(parsed, arg);
      if (!memo.has(key)) {
        // A value may hold a large graph (a query, its tables): a few are kept.
        if (memo.size >= 32) memo.clear();
        const out = {};
        let got = null;
        try {
          const r = evaluateOnce(index, { rel: job.rel, owner: job.owner, line: arg.line || n.line, expression: exprText(parsed, arg), _out: out });
          if (r.found && r.kind !== 'unknown' && !r.error) got = { value: out.value, display: r.display };
        } catch { /* the call's line is not computed */ }
        memo.set(key, got);
      }
      const got = memo.get(key);
      if (got) { value = cloneValue(got.value); display = got.display; }
    }
    if (!value) { sites.push({ method: m.name, line: n.line, display: '?' }); continue; }
    sites.push({ method: m.name, line: n.line, display: display || shortText(value), value });
  }
  const known = sites.filter((x) => x.value);
  const texts = new Set(known.map((x) => x.display));
  if (known.length && known.length === sites.length && texts.size === 1) {
    const listed = sites.map(({ method: mm, line, display }) => ({ method: mm, line, display }));
    return { value: known[0].value, display: known[0].display, from: known.map((x) => x.method + ':' + x.line).join(', '), sites: listed, all: listed };
  }
  return { value: null, sites: sites.map(({ method: mm, line, display }) => ({ method: mm, line, display })) };
}

function shortText(value) {
  return value && value.k === 'str' ? value.v : value && 'v' in value ? String(value.v) : value ? value.k : '';
}

function locate(index, { rel, owner = '', line, range = null }) {
  if (range) line = range[1];
  const mod = moduleOf(index, rel);
  if (!mod) throw new Error('Модуль не поддерживается: ' + rel);
  const parsed = owner ? mod.exts.find((x) => x.owner === owner) : mod.base;
  const method = parsed && [...parsed.methods.values()].find((x) => x.line <= line && line <= (x.endLine || x.line) && (!range || x.line <= range[0]));
  if (!method) throw new Error('Курсор не внутри процедуры или функции');
  return { mod, parsed, method };
}

// The target at a stop of the 1C debugger without running the method: what to
// evaluate in the frame (debug-stop.mjs, direct), or why the stop does not show it.
function directAtStop(index, job) {
  const { parsed, method } = locate(index, job);
  const node = job.expression ? expressionNode(parsed, method, job.line, job.expression) : null;
  const lname = node ? '' : String(job.variable || '').toLowerCase();
  const probe = { sites: new Map(), node, lname, variable: job.variable || '', line: job.line, result: !node && (!lname || lname === method.lname) };
  const plan = stopPlan(parsed, method, probe, job.debugStop);
  return { method: method.name, debugStop: { line: plan.line, reason: plan.reason, direct: plan.direct } };
}

function evaluateOnce(index, { rel, owner = '', line, variable = '', expression = '', range = null, mocks = null, check = false, inputs = null, pastReturns = false, maxKept = 0, debugStop = null, needs = null, _out = null, engine = 'auto', executionInfo = false, effects = false, allQuestions = false, budget = null, coverage = false, view = null }) {
  // The debugger: the lines [from, to] of a method; its variables after them.
  if (range) { line = range[1]; variable = ''; expression = ''; }
  const mod = moduleOf(index, rel);
  if (!mod) throw new Error('Модуль не поддерживается: ' + rel);
  const parsed = owner ? mod.exts.find((x) => x.owner === owner) : mod.base;
  let method = parsed && [...parsed.methods.values()].find((x) => x.line <= line && line <= (x.endLine || x.line) && (!range || x.line <= range[0]));
  if (!method) throw new Error('Курсор не внутри процедуры или функции');
  const stoppedStatement = !range && debugStop && debugStop.locals && statementAtStop(method, line, debugStop);
  if (stoppedStatement) {
    inputs = new Map(inputs || []);
    const params = method.params.slice();
    for (const [name, value] of Object.entries(debugStop.locals)) {
      const lname = name.toLowerCase();
      inputs.set(lname, answerValue(value, name));
      if (!params.some(p => p.lname === lname)) params.push({ name, lname });
    }
    // Clone only the entry method; its called functions keep their original bodies.
    method = { ...method, params, body: [stoppedStatement] };
  }
  // A smaller budget than a form's: the user waits for the value. Calls made for
  // their values are followed deeper than for a form: one value is wanted, and
  // library checks (ПроверитьПараметр → Проверить → ПодставитьПараметрыВСтроку) nest.
  // budget: a smaller one of the static check, which runs many methods ({ maxSteps, pureSteps, callSteps, nestedCallSteps }).
  const a = new FormAnalyzer(index, mod.kind === 'form' ? mod.name : '', { mocks, rel, newObject: mod.kind !== 'form', unknownInputData: mod.kind === 'form', openChoiceLists: mod.kind === 'form', deferContinuations: true, moduleVarsUnknown: true, cutCallsWrite: true, maxSteps: STEPS, strict: true, runText: !!allQuestions, pureDepth: 8, pureSteps: 250_000, callSteps: 250_000, nestedCallSteps: 100_000, dialogs: check ? 'unknown' : 'default', checking: !!check, computing: !check, pastReturns, coverage, needs, ...(maxKept ? { maxKept } : {}), ...(budget || {}), // The look of spreadsheet documents: for the page of a result and the values window.
    ...(check ? {} : { look: true }) });
  if (stoppedStatement && debugStop.context) a.stoppedContext = { src: parsed,
    values: new Map(Object.entries(debugStop.context).map(([name, value]) => [name.toLowerCase(), answerValue(value, name)])) };
  const node = expression ? expressionNode(parsed, method, line, expression) : null;
  if (expression && !node) throw Object.assign(new Error('INVALID_ARGUMENT: Выражение «' + expression + '» не найдено в строке ' + line + ' метода: expression — часть кода этой строки, как она написана (с её именами переменных), а line — номер строки, где она стоит.'), { code: 'INVALID_ARGUMENT' });
  const lname = node ? '' : String(variable || '').toLowerCase();
  const useResult = !range && !node && (!lname || lname === method.lname);
  const roots = node ? [node] : useResult ? returnValues(method.body) : [];
  const probeAt = {
    method, line, lname, variable, node, taken: false, value: undefined, range, stop: !useResult, result: useResult,
    // The questions of what the value depends on (the slice): the statements that
    // change it, the branches it depends on.
    // allQuestions: a run (code-run.mjs) asks what decides its effects too, not only its value.
    rel: range || check || allQuestions ? null : { conds: new Map(), values: new Map() },
    exprText: expression ? normalizedExpr(expression) : '',
    // An expression that an assignment of the line sets (Заголовки.Организация = ...):
    // the variable it starts from is computed by the method too.
    ...(range ? everyAssigned(method) : dependencies(method, lname || (node ? exprRootName(expression) : ''), roots)),
    params: new Map(method.params.map((p) => [p.lname, p.name])),
    conds: new Set(), values: new Set(), otherValues: new Set(), kinds: new Map(), assigning: 0,
    // Where the method reads its questions (a debugger's stop answers them: debug-stop.mjs).
    sites: new Map(),
    // Set by the run; here from the start for one shape of the object the hot code reads.
    path: undefined, loops: undefined, linePath: undefined, lineLoops: undefined, passedReturns: undefined,
    before: undefined, after: undefined, matters: undefined, dialogs: undefined,
  };
  a.probe = probeAt;
  // The method's parameters: the values given as answers, else unknown. The
  // text a parameter that is the variable brings in (a procedure adding to the
  // text it is given) is a question of its own.
  const answer = (name) => {
    const key = (PARAM_QUESTION + name).toLowerCase();
    const found = mocks && mocks.values ? Object.entries(mocks.values).find(([k]) => k.toLowerCase() === key) : null;
    return found ? answerValue(found[1], name) : null;
  };
  const args = method.params.map((p) => ({ value: answer(p.name) || (inputs && inputs.get(p.lname)) || { k: 'unknown', text: p.name }, ref: null }));
  const own = method.params.find((p) => p.lname === lname);
  if (own && !answer(own.name) && !(inputs && inputs.has(own.lname))) { probeAt.values.add(PARAM_QUESTION + own.name); probeAt.kinds.set(PARAM_QUESTION + own.name, 'text'); a.noteSite(PARAM_QUESTION + own.name, null, 'param'); }
  let result = { k: 'undef' };
  let error = '';
  let incomplete = false;
  let err = null;
  let execution = { engine: 'interpreter', reason: 'cursor, debugger or code check' };
  try {
    // Compilation applies only to a complete function result, not to a stop,
    // a slice, or a speculative check. Mocks that override calls/conditions
    // must keep going through the analyzer. The compiler proves a closed
    // effect-free call graph before attempting execution; a guarded refusal
    // discards its isolated runtime and starts the original path untouched.
    // generate (tables made up for queries) is seen by the compiled code's runtime too.
    const pureMocks = !mocks || Object.entries(mocks).every(([key, value]) => !value || !Object.keys(value).length || key === 'generate' || key === 'now'
      || key === 'values' && Object.keys(value).every(k => k.startsWith(PARAM_QUESTION)));
    if (useResult && mod.kind !== 'form' && !check && !debugStop && !pastReturns && !owner && engine !== 'interpreter' && pureMocks && !coverage) {
      let isolated = null;
      const literal = value => ({ t: 'lit', v: value || { k: 'undef' } });
      let isolatedFrame = null;
      const platform = (operation, node, values = [], refs = [], builtinName = '') => {
        const runtime = isolated ||= new FormAnalyzer(index, '', a.options);
        // The interpreter itself: the compiled code calls its collections' subsets
        // (fieldGet, directMethod...) without this bridge.
        if (operation === 'direct') return runtime;
        const frame = isolatedFrame ||= { vars: new Map(), src: method.module, module: mod, method: null, formCtx: false, ctx: 'server' };
        const context=node && node.compiledContext;
        frame.src=context?context.method.module:method.module;frame.module=context?context.module:mod;frame.method=context?context.method:method;
        // A field, an index or an operator: no arguments to bind and no statements
        // to run in this frame, so none of the per-call nodes below.
        if (operation === 'member' || operation === 'setMember' || operation === 'index') {
          frame.condBase = 0;
          runtime.stack.push(frame);
          try {
            if (operation === 'member') return runtime.force(runtime.getMember(values[0], node.name, node.lname, node));
            if (operation === 'index') return runtime.force(runtime.getIndex(values[0], values[1], node));
            runtime.setMember(values[0], node.name, node.lname, values[1], node);
            return runtime.force({ k: 'undef' });
          } finally { runtime.stack.pop(); }
        }
        frame.partialReturns=[];frame.returnVars=[];frame.returnConds=[];frame.condBase=0;
        const offset = operation === 'method' ? 1 : 0;
        const callArgs = [];
        for (let n = 0; n + offset < values.length; n++) {
          const value = values[n + offset];
          if (value === null) { callArgs.push(null); continue; }
          const ref = refs[n + offset];
          if (!ref) { callArgs.push(literal(value)); continue; }
          const name = '__compiled_arg_' + n; frame.vars.set(name, value);
          callArgs.push({ t: 'id', name, lname: name });
        }
        runtime.stack.push(frame);
        let result = { k: 'undef' };
        try {
          const prepared = { ...node, args: callArgs };
          switch (operation) {
            case 'builtin': result = runtime.builtin(builtinName, prepared); break;
            case 'intrinsic': result=bspIntrinsic(runtime,node.callee.obj.name,node.callee.lname,runtime.argList(prepared.args),prepared);break;
            case 'construct': result = runtime.construct(prepared); break;
            case 'global': result = runtime.resolveId(node); break;
            case 'member': result = runtime.getMember(values[0], node.name, node.lname, node); break;
            case 'index': result = runtime.getIndex(values[0], values[1], node); break;
            case 'setMember': runtime.setMember(values[0], node.name, node.lname, values[1], node); break;
            case 'setIndex': runtime.assign({ ...node, t: 'index', obj: literal(values[0]), index: literal(values[1]) }, values[2], node); break;
            case 'method': result = runtime.callMethod(values[0], node.callee.name, node.callee.lname, prepared); break;
            case 'binary': result = runtime.binary({ ...node, l: literal(values[0]), r: literal(values[1]) }); break;
            case 'unary': result = runtime.unary({ ...node, e: literal(values[0]) }); break;
            case 'truth': {const t=runtime.truth(values[0],node);result=t===null?{k:'unknown'}:{k:'bool',v:t};break;}
            case 'raise': result=runtime.execStatement({...prepared,t:'raise'});break;
            case 'normalizeInput': {
              const visited=new Set();
              const visit=value=>{
                if(!value||typeof value!=='object'||visited.has(value))return;visited.add(value);
                if(value.k==='struct'&&value.isMap){
                  const fields=[...value.map.values()];value.map.clear();
                  for(const field of fields)value.map.set(runtime.keyOf(value,field.key||{k:'str',v:field.name}),field);
                }
                if(value instanceof Map){for(const [key,item]of value){visit(key);visit(item);}return;}
                if(value.k==='struct')visit(value.owner);
                for(const descriptor of Object.values(Object.getOwnPropertyDescriptors(value)))if('value'in descriptor)visit(descriptor.value);
              };
              visit(values[0]);result=values[0];break;
            }
            case 'iterate': {
              const coll = values[0];
              runtime.checkIterable(coll, node);
              const items = coll.k === 'array' && !coll.conds.some(Boolean) ? coll.items
                : coll.k === 'struct' && !coll.open ? (runtime.strict ? mapFields(coll) : [...coll.map.values()]).map(f => runtime.keyValue(f))
                : coll.k === 'rec' && coll.vt && !coll.vt.columns.has('*') ? (runtime.strict ? [...coll.vt.columns.keys()].map(c => runtime.columnRec(coll.vt, c)) : columnItems(coll.vt)) : null;
              result = items ? { k: 'array', items, conds: items.map(() => null) } : { k: 'unknown' }; break;
            }
          }
          if (refs.length > offset) refs.slice(offset).forEach((ref, n) => {
            const value = frame.vars.get('__compiled_arg_' + n);
            if (ref && value !== undefined) ref.set(value);
          });
          return operation==='intrinsic'?{provided:result!==undefined,value:result===undefined?undefined:runtime.force(result)}:runtime.force(result);
        } finally { runtime.stack.pop(); if (frame.vars.size) frame.vars.clear(); }
      };
      const fast = evaluateCompiled(mod, method, args, a.options,
        (name, node, refs) => platform('builtin', node, node.args.map(n => n ? n.v : null), refs, name), platform,
        name => index.commonModule(name));
      execution = fast.used ? { engine: 'compiled', cached: fast.reused, methods: fast.methods, ...(executionInfo ? { ir: fast.ir, interpretedTryBlocks: 0 } : {}) }
        : { engine: 'interpreter', reason: fast.reason };
      if (fast.used) {
        result = fast.value;
        if(isolated){for(const [key,value]of isolated.platformErrors)a.platformErrors.set(key,{...value,top:value.path===method.module.name&&value.method===method.name});for(const [key,value]of isolated.notes)a.notes.set(key,value);for(const [key,value]of isolated.actions)a.actions.set(key,value);if(isolated.tableGenerator)a.tableGenerator=isolated.tableGenerator;if(isolated.queryGaps)a.queryGaps=isolated.queryGaps;}
      }
    } else if (engine === 'interpreter' || !pureMocks || coverage) execution = { engine: 'interpreter', reason: engine === 'interpreter' ? 'requested' : coverage ? 'coverage' : 'mock overrides' };
    if (execution.engine === 'interpreter') {
      a.runBodyOf(mod, mod.kind === 'form');
      if (allQuestions && useResult && !check) a.later = [];
      result = a.invokeMethod(mod, method, args, mod.kind === 'form');
      a.runLater();
      // Асинх: the run waits for the method, its value and its exception are the run's.
      if (allQuestions && useResult && method.isAsync && result && result.k === 'promise') {
        if (result.error) throw new BslException(result.error);
        result = a.askClient(result.value);
      }
    }
  } catch (e) {
    // The value is taken: the run stops there.
    if (!(e instanceof ProbeTaken)) err = e;
  }
  // The value is taken and the run went on on another path (a branch of a
  // condition): what failed there is not the value's.
  if (err && !range && !useResult && probeAt.value !== undefined) err = null;
  if (err) {
    incomplete = err?.constructor?.name !== 'BslException';
    // The calls of the code nest as deep as the engine's own stack allows.
    const deep = err instanceof DepthExceeded || (err instanceof RangeError && /call stack/i.test(err.message));
    error = deep ? 'вложенность вызовов больше ' + (err instanceof DepthExceeded ? a.options.maxDepth.toLocaleString('ru-RU') + ' (' + err.message + ')' : 'допустимой')
      : err instanceof TimeExceeded ? 'превышено время выполнения: ' + a.options.seconds + ' с'
      : err instanceof MemoryBudgetExceeded
      ? 'метод ветвится так, что состояния путей не помещаются в память — анализ остановлен по лимиту сохранённых значений (' + a.options.maxKept.toLocaleString('ru-RU') + ')'
      : err && err.constructor && err.constructor.name === 'BudgetExceeded'
      ? a.options.full ? 'превышен предел шагов: ' + a.options.maxSteps.toLocaleString('ru-RU')
      : 'метод выполняет слишком много кода — анализ остановлен по лимиту шагов (' + a.options.maxSteps.toLocaleString('ru-RU') + ')'
      : String((err && err.message) || err);
  }
  const probed = !useResult && (range ? probeAt.taken : probeAt.value !== undefined);
  // The debugger has no value of its own: its variables are the result.
  const value = range ? { k: 'undef' } : a.force(probed ? probeAt.value : result);
  if (_out) _out.value = value;
  // A condition read as a value on the way (?(Х, ...)) is asked as a condition.
  const answeredConds = new Set(Object.keys((mocks && mocks.conditions) || {}).map((c) => c.toLowerCase()));
  const asCondition = (x) => {
    const c = x.startsWith(PARAM_QUESTION) ? x.slice(PARAM_QUESTION.length) : x;
    return probeAt.conds.has(c) || a.unknownConds.has(c) || answeredConds.has(c.toLowerCase());
  };
  // A value the analysis knows depends on no answer: other branches join into an
  // unknown one. Only the conditions the line is reached under are asked then.
  const settled = probed && !range && settledValue(a, value, 0);
  const onPath = (c) => !settled || (probeAt.path || []).some((p) => typeof p === 'string' && p.includes(c));
  // A loop the line is in: the value is of its first round, the rounds are asked.
  const loops = new Set(probeAt.loops || []);
  const values = settled ? [...probeAt.values, ...probeAt.otherValues].filter((x) => loops.has(x)) : [...probeAt.values].filter((x) => !asCondition(x));
  const allOther = settled ? [] : [...new Set([...probeAt.otherValues, ...a.unknownCalls.keys()])].filter((x) => !probeAt.values.has(x) && !asCondition(x));
  const allConds = [...probeAt.conds].filter(onPath);
  const allOtherConds = [...a.unknownConds.keys()].filter((c) => !probeAt.conds.has(c) && onPath(c));
  // The slice: what the statements changing the value and the branches it depends
  // on met. When it leaves nothing to ask about an unknown value, all of it is asked.
  const slice = probeAt.rel;
  // What a call met is asked only when the call itself is not.
  const kept = (m, x, asked) => m.has(x) && [...m.get(x)].some((o) => !o || (!o.startsWith(QUIET_OWNER) && !asked.has(o)));
  let otherValues = slice ? allOther.filter((x) => kept(slice.values, x, new Set(values))) : allOther;
  const asked = new Set([...values, ...otherValues]);
  // A call asked whose value a few conditions decide: they are easier to answer than
  // its text, and with them it is computed.
  const owned = new Map();
  const callOf = (o) => (o.startsWith(QUIET_OWNER) ? o.slice(QUIET_OWNER.length) : o);
  if (slice) for (const owners of slice.conds.values()) for (const o of owners) if (o) owned.set(callOf(o), (owned.get(callOf(o)) || 0) + 1);
  const askedFew = new Set([...asked].filter((o) => owned.has(o) && owned.get(o) <= FEW_CONDITIONS));
  const keptCond = (c) => kept(slice.conds, c, asked) || [...slice.conds.get(c) || []].some((o) => o && askedFew.has(callOf(o)));
  let conditions = slice ? allConds.filter(keptCond) : allConds;
  let otherConditions = slice ? allOtherConds.filter(keptCond) : allOtherConds;
  if (!settled && !range && value.k === 'unknown' && !values.length && !conditions.length && !otherConditions.length && !otherValues.length) {
    conditions = allConds; otherConditions = allOtherConds; otherValues = allOther;
  }
  otherConditions = otherConditions.slice(0, 60);
  otherValues = otherValues.slice(0, 60);
  // The answers the run went by, spelled as given, in the order they decided.
  const given = new Map(Object.keys((mocks && mocks.conditions) || {}).map((c) => [mockKey(c), c]));
  const answered = [...a.usedAnswers].map((k) => given.get(k)).filter((c) => c !== undefined);
  const valueDisplay = describeValue(a, value, 0);
  let inspection = null, inspectionError = '';
  try { inspection = inspectionPack(value, { host: a.hostSide() }); } catch (e) { inspectionError = e.message; }
  return {
    method: method.name,
    variable: probed && !node ? variable : '',
    expression: node ? expression : '',
    found: useResult || probed,
    kind: value.k,
    text: value.k === 'str' ? value.v : null,
    display: valueDisplay,
    inspection, inspectionError,
    // What a viewer given with the job makes of the value (view(analyzer, value)).
    ...(view ? { view: useResult || probed ? view(a, value) : null } : {}),
    // A template of an object (ПолучитьМакет): { collection, object, template, kind } — the editor opens it.
    template: value.templateOf || null,
    shown: value.k === 'unknown' ? value.text || '' : '',
    // A part of the value (a field, an item) the analysis does not know.
    partial: value.k !== 'unknown' && holdsUnknown(a, value, 0),
    // Parts of the value that are no value: data of the session (ТекущийПользователь), what an object
    // of the platform keeps and the analysis does not model — [{ kind: data | value, name }].
    notComputed: notComputedParts(a, value),
    // What the run met and does not do: a report put out with it is not in its document.
    unsupported: [...(a.unsupported || [])],
    // Questions: the method's own conditions first; values the result is
    // computed from (a call the analysis did not follow among them).
    conditions,
    otherConditions,
    values,
    otherValues,
    answered,
    // Возврат lines passed to reach a line after them (pastReturns).
    passedReturns: probeAt.passedReturns || [],
    // The branches the run took (coverage asked): [{ path, line, method, text, last, hasElse, ways }].
    ...(a.coverage ? { coverage: [...a.coverage.values()].map((e) => ({ ...e, ways: [...e.ways] })) } : {}),
    // The loops over collections not known the run met (rounds asked or not): a
    // line after one may be reached only when it runs.
    loops: [...new Set([...probeAt.values, ...probeAt.otherValues])].filter((x) => x.startsWith(LOOP_QUESTION)),
    // The loops the line itself is in: none of their rounds would not reach it.
    lineLoops: [...new Set(probeAt.loops || [])].filter((x) => typeof x === 'string' && x.startsWith(LOOP_QUESTION)),
    // The conditions the line was reached under ("НЕ (X)" for X false).
    path: (probeAt.path || []).filter((p) => typeof p === 'string'),
    valueKinds: Object.fromEntries([...values, ...otherValues].map((x) => [x, probeAt.kinds.get(x) || 'any'])),
    // The method's own questions first.
    dialogs: [...(probeAt.dialogs || new Map()).values()].sort((x, y) => y.own - x.own),
    notes: [...a.notes.keys()],
    variables: range && probeAt.after ? variablesOf(a, method, probeAt.before, probeAt.after) : null,
    // Errors of the platform the run met: { message, module, path, line, method,
    // conds (the path's conditions; none — on every path), handled (in a Попытка) }.
    errors: [...a.platformErrors.values()],
    incomplete,
    cut: !!a.loopCut || [...a.notes.keys()].some((n) => /^(budget|depth):/.test(n)),
    error,
    // A stop of the 1C debugger in the method (job.debugStop: { line }): the questions it answers.
    debugStop: debugStop ? stopPlan(parsed, method, probeAt, debugStop) : null,
    ...(executionInfo ? { execution } : {}),
    // What 1C would do beyond the value (Сообщить, Записать, Закрыть): code-run.mjs.
    ...(effects ? { effects: [...a.actions.values()].map((x) => ({ kind: x.kind, text: x.text, at: x.src, conditional: x.cond })),
      // What a query run over mocks.tables lacked: { kind: table | field | param, name }.
      queryGaps: [...(a.queryGaps || new Map()).values()],
      // The tables made up for the queries (no mocks.tables): { name: [{ Поле: value }] }.
      generatedTables: a.tableGenerator ? a.tableGenerator.report() : null } : {}),
  };
}

// A value no answer can change: a primitive, an array or a structure of them.
function settledValue(a, value, depth) {
  const v = a.force(value);
  if (!v) return false;
  if (SETTLED.has(v.k)) return true;
  if (depth > 3) return false;
  if (v.k === 'array') return v.items.every((x) => settledValue(a, x, depth + 1));
  if (v.k === 'struct') return [...v.map.values()].every((f) => settledValue(a, f.value, depth + 1));
  return false;
}

function notComputedParts(a, value) {
  const out = new Map();
  const visit = (x, depth) => {
    const v = a.force(x);
    if (!v) return;
    if (v.k === 'data') out.set('data:' + v.path, { kind: 'data', name: v.path });
    else if (v.k === 'rec' && v.notComputed) out.set(v.notComputed, { kind: 'value', name: v.notComputed });
    else if (depth > 3) return;
    else if (v.k === 'array') v.items.forEach((y) => visit(y, depth + 1));
    else if (v.k === 'struct') for (const f of v.map.values()) visit(f.value, depth + 1);
  };
  visit(value, 0);
  for (const name of a.lostResults || []) out.set(name, { kind: 'value', name });
  // Calls of code the dump does not have: what they give, and that they change nothing given, is the user's to say.
  // A call inside a condition the caller answered is answered with it.
  const answered = a.lostCalls ? [...a.mocks.conditions.keys(), ...a.mocks.values.keys()] : [];
  for (const name of a.lostCalls || []) if (!answered.some((k) => k.includes(mockKey(name)))) out.set('call:' + name, { kind: 'call', name });
  return [...out.values()];
}

function holdsUnknown(a, value, depth) {
  const v = a.force(value);
  if (!v) return false;
  if (v.k === 'unknown') return true;
  if (v.k === 'rec' && v.host && v.host.describe) { const d = v.host.describe(a.hostSide(), v); return !d || d.unknown; }
  if (depth > 3) return false;
  if (v.k === 'array') return v.items.some((x) => holdsUnknown(a, x, depth + 1));
  if (v.k === 'struct') return [...v.map.values()].some((f) => holdsUnknown(a, f.value, depth + 1));
  return false;
}

// The debugger's table: the variables of the method after the range — their
// value and type, and whether the range changed them.
function variablesOf(a, method, before, after) {
  const names = new Map(method.params.map((p) => [p.lname, p.name]));
  walkNodes(method.body, (n) => {
    if (n.t === 'assign' && n.target && n.target.t === 'id' && !names.has(n.target.lname)) names.set(n.target.lname, n.target.name);
    if ((n.t === 'foreach' || n.t === 'for') && n.lvar && !names.has(n.lvar)) names.set(n.lvar, n.var);
  });
  const out = [];
  for (const [lname, raw] of after) {
    if (!names.has(lname)) continue;
    const v = a.force(raw);
    const display = describeValue(a, v, 0);
    const was = before && before.has(lname) ? describeValue(a, before.get(lname), 0) : undefined;
    out.push({ name: names.get(lname), kind: v ? v.k : 'undef', display: display.length > 4000 ? display.slice(0, 4000) + '…' : display, changed: was !== display });
  }
  return out;
}

// The debugger's questions skip a variable the method assigns while it is
// not known: the code that computes it holds them.
function everyAssigned(method) {
  const computed = new Set();
  walkNodes(method.body, (n) => { if (n.t === 'assign' && n.target && n.target.t === 'id') computed.add(n.target.lname); });
  return { deps: new Set(), computed };
}

// Several runs with the same index (the variants of the dialog's table): each
// mocks of `variants`; a condition a run meets that its answers do not give is
// Ложь, the run repeated until none is new (at most 4 times).
export function evaluateVariants(index, job) {
  return job.variants.map((mocks) => {
    const given = { conditions: { ...(mocks.conditions || {}) }, values: { ...(mocks.values || {}) } };
    let r;
    for (let round = 0; round < 4; round++) {
      r = evaluateFully(index, { ...job, mocks: given });
      const fresh = [...r.conditions, ...r.otherConditions].filter((c) => !(c in given.conditions));
      if (r.kind !== 'unknown' || !fresh.length) break;
      for (const c of fresh) given.conditions[c] = false;
    }
    return r;
  });
}

// The expression node of the method that a text of the line names: the one
// that starts nearest above the line (an expression may span lines). The target
// of an assignment (Запрос.Текст = ...) is never computed: its value is the one
// assigned.
function expressionNode(parsed, method, line, expression) {
  const want = normalizedExpr(expression);
  const same = (n) => { const text = exprText(parsed, n); return text === want || text.toLowerCase() === want.toLowerCase(); };
  const targets = new Map();
  walkNodes(method.body, (n) => { if (n.t === 'assign' && n.target && n.value) targets.set(n.target, n.value); });
  let best = null;
  walkNodes(method.body, (n) => {
    if (n.s == null || !n.t || n.line > line || !same(n)) return;
    const node = targets.get(n) || n;
    if (!best || n.line > best.line || (n.line === best.line && targets.has(n))) best = node;
  });
  return best;
}

function normalizedExpr(text) {
  return String(text).replace(/"(?:[^"]|"")*"|\/\/[^\n]*/g, (m) => (m[0] === '"' ? m : '')).replace(/\s+/g, ' ').trim();
}

// The variables of the method a value is computed from: the variable itself,
// those its assignments (or the expressions `roots`) read, and so on; only the
// ones the method assigns (a loop variable too) — the others are inputs.
function dependencies(method, lname, roots) {
  const assigned = new Map();
  const computed = new Set();
  const add = (name, n) => { if (!assigned.has(name)) assigned.set(name, []); if (n) assigned.get(name).push(n); };
  walkNodes(method.body, (n) => {
    if (n.t === 'assign' && n.target && n.target.t === 'id') { add(n.target.lname, n.value); computed.add(n.target.lname); }
    if ((n.t === 'foreach' || n.t === 'for') && n.lvar) add(n.lvar, n.coll || n.to);
  });
  // An object of the method changes through its properties and the calls given
  // it (Запрос.Текст = ..., Запрос.УстановитьПараметр(..), ДополнитьТекст(Запрос, Поле)):
  // what they read is what the object holds.
  const changes = [];
  walkNodes(method.body, (n) => {
    if (n.t === 'assign' && n.target && n.target.t !== 'id') {
      const root = rootId(n.target);
      if (root) { changes.push({ roots: [root], node: n }); computed.add(root); }
    }
    if (n.t === 'call') {
      const roots = new Set();
      const callee = rootId(n.callee);
      if (callee && n.callee.t !== 'id') roots.add(callee);
      for (const a of n.args || []) { const r = a && !(a.t === 'call' && a.callee.t === 'id') && rootId(a); if (r) roots.add(r); }
      if (roots.size) changes.push({ roots: [...roots], node: n });
    }
  });
  const deps = new Set();
  const queue = [];
  // Only the method's own variables: a global name (Справочники, a common module) is none.
  const own = new Set([...assigned.keys(), ...method.params.map((p) => p.lname)]);
  walkNodes(method.body, (n) => { if (n.t === 'var') for (const x of n.names) own.add(x.toLowerCase()); });
  const need = (name) => { if (own.has(name) && (assigned.has(name) || changes.some((c) => c.roots.includes(name))) && !deps.has(name)) { deps.add(name); queue.push(name); } };
  const reads = (node) => walkNodes(node, (n) => { if (n.t === 'id') need(n.lname); });
  if (lname) { deps.add(lname); queue.push(lname); }
  for (const r of roots) reads(r);
  const done = new Set();
  while (queue.length) {
    const name = queue.pop();
    for (const rhs of assigned.get(name) || []) reads(rhs);
    for (const c of changes) if (!done.has(c) && c.roots.includes(name)) { done.add(c); reads(c.node); }
  }
  // A loop variable is an element of its collection: a property of it is a
  // question; a variable an assignment computes is not.
  return { deps, computed: new Set([...deps].filter((x) => computed.has(x) || x === lname)) };
}

// The variable a member chain written as text starts from (Заголовки.Организация).
function exprRootName(text) {
  const m = /^\s*([A-Za-zА-Яа-яЁё_][\wА-Яа-яЁё]*)\s*[.[]/.exec(String(text || ''));
  return m ? m[1].toLowerCase() : '';
}

// The variable a chain starts from (Запрос.Текст, Таблица[0].Поле, Запрос.Выполнить()).
function rootId(node) {
  let n = node;
  while (n && (n.t === 'member' || n.t === 'index' || n.t === 'call' || n.t === 'paren')) n = n.t === 'call' ? n.callee : n.t === 'paren' ? n.e : n.obj;
  return n && n.t === 'id' ? n.lname : null;
}

function returnValues(body) {
  const out = [];
  walkNodes(body, (n) => { if (n.t === 'return' && n.value) out.push(n.value); });
  return out;
}

function walkNodes(node, fn) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const x of node) walkNodes(x, fn); return; }
  if (node.t) fn(node);
  for (const key of Object.keys(node)) {
    const x = node[key];
    if (x && typeof x === 'object' && key !== 'module') walkNodes(x, fn);
  }
}

// A value as the user reads it: a string as it is, a number, Истина, a date,
// the items of an array and the fields of a structure (two levels deep).
function describeValue(a, value, depth) {
  const v = a.force(value);
  if (!v) return '?';
  switch (v.k) {
    case 'str': return depth ? JSON.stringify(v.v) : v.v;
    case 'num': return a.stringOf(v) ?? numberText(v.v);
    case 'date': return dateText(v.v);
    case 'unknown': return '? ' + (v.text || '');
    // An Асинх method's result: what Ждать gives.
    case 'promise': return v.error ? 'Обещание (исключение: ' + v.error + ')' : 'Обещание: ' + describeValue(a, v.value, depth);
    case 'array': return depth > 1 ? 'Массив (' + v.items.length + ')' : '[' + v.items.map((x) => describeValue(a, x, depth + 1)).join(', ') + ']';
    case 'struct': return depth > 1 ? 'Структура (' + v.map.size + ')'
      : '{' + [...v.map.values()].map((f) => f.name + ': ' + describeValue(a, f.value, depth + 1)).join(', ') + '}';
    case 'rec': { const d = v.host && v.host.describe && v.host.describe(a.hostSide(), v); return d ? depth ? v.type : d.text : show(v); }
    default: return show(v);
  }
}
