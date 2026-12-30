// A stop of the 1C debugger in the method «Вычислить значение» evaluates
// (evaluateAt with job.stop): which of the method's questions the stopped frame
// answers, and with what expression.
//
// The frame shows values at the stop line F; a question needs its value where the
// method reads it (line R). They are the same value when no statement run between
// R and F changes it: no assignment to the variable the question starts from, to
// its property, no method of it that changes it, no call it is given to, no call
// of the module's methods for a name outside the method (a form's attribute, a
// module variable), no Ждать and no Выполнить. Loops around R or F widen the span
// to the whole loop: the iterations before ran it. The check is by the method's
// syntax tree and conservative: a doubtful question stays a question.
//
// An expression is evaluated in the frame only when it has no side effects: its
// calls are functions of the platform that change nothing (PURE_FUNCTIONS) and
// methods that read (PURE_METHODS). Others are marked `calls`: the window
// evaluates them only when the user allows calls.
//
// direct: the target itself at the stop — an expression of the stop's statement,
// or a variable after its line when the stop follows that line in the same block.
import { exprText } from './bsl-parser.mjs';
import { PARAM_QUESTION } from './form-interpreter.mjs';

const PURE_FUNCTIONS = new Set([
  'строка', 'число', 'дата', 'булево', 'тип', 'типзнч', 'значениезаполнено', 'стрдлина', 'стрнайти', 'найти', 'лев', 'прав', 'сред',
  'врег', 'нрег', 'трег', 'сокрл', 'сокрп', 'сокрлп', 'стрзаменить', 'стршаблон', 'стрначинаетсяс', 'стрзаканчиваетсяна', 'стрразделить',
  'стрсоединить', 'стрчисловхождений', 'стрполучитьстроку', 'стрчислострок', 'пустаястрока', 'символ', 'кодсимвола', 'формат', 'нстр',
  'xmlстрока', 'xmlзначение', 'xmlтип', 'цел', 'окр', 'мин', 'макс', 'год', 'месяц', 'день', 'час', 'минута', 'секунда',
  'началогода', 'конецгода', 'началоквартала', 'конецквартала', 'началомесяца', 'конецмесяца', 'началонедели', 'конецнедели',
  'началодня', 'конецдня', 'началочаса', 'конецчаса', 'началоминуты', 'конецминуты', 'деньгода', 'деньнедели', 'неделягода',
  'добавитьмесяц', 'текущаядата', 'текущаядатасеанса', 'предопределенноезначение',
  'string', 'number', 'date', 'boolean', 'type', 'typeof', 'valueisfilled', 'strlen', 'strfind', 'find', 'left', 'right', 'mid',
  'upper', 'lower', 'title', 'triml', 'trimr', 'trimall', 'strreplace', 'strtemplate', 'strstartswith', 'strendswith', 'strsplit',
  'strconcat', 'stroccurrencecount', 'strgetline', 'strlinecount', 'isblankstring', 'char', 'charcode', 'format', 'nstr',
  'xmlstring', 'xmlvalue', 'xmltype', 'int', 'round', 'min', 'max', 'year', 'month', 'day', 'hour', 'minute', 'second',
  'begofyear', 'endofyear', 'begofquarter', 'endofquarter', 'begofmonth', 'endofmonth', 'begofweek', 'endofweek',
  'begofday', 'endofday', 'begofhour', 'endofhour', 'begofminute', 'endofminute', 'dayofyear', 'weekday', 'weekofyear',
  'addmonth', 'currentdate', 'currentsessiondate', 'predefinedvalue',
]);
// Methods of any object that only read it.
const PURE_METHODS = new Set([
  'количество', 'получить', 'найти', 'свойство', 'вграница', 'индекс', 'содержиттип', 'типы', 'пустая', 'уникальныйидентификатор',
  'метаданные', 'выгрузитьколонку', 'выгрузитьзначения', 'итог', 'скопировать', 'скопироватьколонки', 'найтистроки', 'найтипозначению',
  'найтипоидентификатору', 'получитьэлементы', 'получитьидентификатор',
  'count', 'get', 'find', 'property', 'ubound', 'indexof', 'containstype', 'types', 'isempty', 'uuid', 'metadata', 'unloadcolumn',
  'unloadvalues', 'total', 'copy', 'copycolumns', 'findrows', 'findbyvalue', 'findbyid', 'getitems', 'getid',
]);
// The object or form the module belongs to: a call given it changes its attributes.
const SELF_NAMES = new Set(['этотобъект', 'thisobject', 'этаформа', 'thisform']);
// Global managers: no variable to change.
const GLOBAL_MANAGERS = new Set(['справочники', 'документы', 'перечисления', 'планывидовхарактеристик', 'планысчетов', 'планывидоврасчета',
  'регистрысведений', 'регистрынакопления', 'регистрыбухгалтерии', 'регистрырасчета', 'бизнеспроцессы', 'задачи', 'планыобмена',
  'журналыдокументов', 'обработки', 'отчеты', 'метаданные', 'catalogs', 'documents', 'enums', 'chartsofcharacteristictypes',
  'chartsofaccounts', 'chartsofcalculationtypes', 'informationregisters', 'accumulationregisters', 'accountingregisters',
  'calculationregisters', 'businessprocesses', 'tasks', 'exchangeplans', 'documentjournals', 'dataprocessors', 'reports', 'metadata']);

function stopChildBlocks(st) {
  if (st.t === 'if') return [...st.branches.map((b) => b.body || []), st.elseBody || []];
  if (st.t === 'for' || st.t === 'foreach' || st.t === 'while') return [st.body || []];
  if (st.t === 'try') return [st.body || [], st.except || []];
  return [];
}

// Every statement of a block and the blocks in it: { st, block, index }.
function stopStatements(body, out = []) {
  (body || []).forEach((st, index) => {
    if (!st) return;
    out.push({ st, block: body, index });
    for (const b of stopChildBlocks(st)) stopStatements(b, out);
  });
  return out;
}

// The expressions a statement computes itself (not those of the blocks in it).
function stopOwnExprs(st) {
  switch (st.t) {
    case 'assign': return [st.target, st.value];
    case 'expr': case 'execute': case 'await': return [st.e];
    case 'return': return [st.value];
    case 'if': return st.branches.map((b) => b.cond);
    case 'foreach': return [st.coll];
    case 'for': return [st.from, st.to];
    case 'while': return [st.cond];
    case 'raise': return st.args || [];
    case 'handler': return [st.a, st.b];
    default: return [];
  }
}

function stopWalk(node, fn) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const x of node) stopWalk(x, fn); return; }
  if (node.t) fn(node);
  for (const key of Object.keys(node)) if (key !== 'module' && node[key] && typeof node[key] === 'object') stopWalk(node[key], fn);
}

// The variables an expression reads: names, not the functions it calls.
function stopRoots(n, out = new Set()) {
  if (!n || typeof n !== 'object') return out;
  if (Array.isArray(n)) { for (const x of n) stopRoots(x, out); return out; }
  if (n.t === 'id') { if (!GLOBAL_MANAGERS.has(n.lname)) out.add(n.lname); return out; }
  if (n.t === 'call') { if (n.callee && n.callee.t !== 'id') stopRoots(n.callee, out); stopRoots(n.args, out); return out; }
  for (const key of Object.keys(n)) if (key !== 'module' && n[key] && typeof n[key] === 'object') stopRoots(n[key], out);
  return out;
}

// The variable a chain of properties and indexes starts from: what a call is
// given when it is given this (Отбор, Объект.Товары); a call's result is a new value.
function stopChainRoot(node) {
  let n = node;
  while (n && (n.t === 'member' || n.t === 'index' || n.t === 'paren')) n = n.t === 'paren' ? n.e : n.obj;
  return n && n.t === 'id' ? n.lname : null;
}

// The variable a call's receiver starts from (Запрос.Выполнить().Выбрать() — Запрос).
function stopReceiverRoot(node) {
  let n = node;
  while (n && (n.t === 'member' || n.t === 'index' || n.t === 'call' || n.t === 'paren')) n = n.t === 'call' ? n.callee : n.t === 'paren' ? n.e : n.obj;
  return n && n.t === 'id' ? n.lname : null;
}

// The method's own variables: the names it assigns, loops over or declares, and its parameters.
function stopOwnNames(method) {
  const own = new Set((method.params || []).map((p) => p.lname));
  stopWalk(method.body, (n) => {
    if (n.t === 'assign' && n.target && n.target.t === 'id') own.add(n.target.lname);
    if ((n.t === 'for' || n.t === 'foreach') && n.lvar) own.add(n.lvar);
    if (n.t === 'var') for (const x of n.names || []) own.add(String(x).toLowerCase());
  });
  return own;
}

// The variables that hold (a part of) what the roots hold, or that the roots
// were taken from: Т = Объект.Товары makes Т.Добавить() a change of Объект and
// Объект.Товары.Добавить() a change of Т.
function stopWatched(method, roots) {
  const links = [];
  stopWalk(method.body, (n) => {
    if (n.t === 'assign' && n.target && n.target.t === 'id' && n.value) links.push([n.target.lname, stopRoots(n.value)]);
    if (n.t === 'foreach' && n.lvar) links.push([n.lvar, stopRoots(n.coll)]);
  });
  const watched = new Set(roots);
  for (let changed = true; changed;) {
    changed = false;
    for (const [name, from] of links) {
      const fromHit = [...from].some((x) => watched.has(x));
      if (fromHit && !watched.has(name)) { watched.add(name); changed = true; }
      if (watched.has(name) && roots.has(name)) for (const x of from) if (!watched.has(x)) { watched.add(x); changed = true; }
    }
  }
  return watched;
}

// Why the statements change what the roots hold, or '' when they do not.
// ctx: { own (the method's names), moduleMethods (lower-case names) }.
function stopHarm(statements, roots, ctx) {
  const watched = stopWatched(ctx.method, roots);
  const outer = [...roots].some((r) => !ctx.own.has(r));
  for (const st of statements) {
    if (st.t === 'execute') return 'Выполнить в строке ' + st.line;
    if (st.t === 'goto') return 'Перейти в строке ' + st.line;
    if (st.t === 'assign') {
      const r = stopReceiverRoot(st.target);
      if (st.target.t === 'id' ? roots.has(st.target.lname) : r && watched.has(r)) return 'присваивается в строке ' + st.line;
    }
    if ((st.t === 'for' || st.t === 'foreach') && roots.has(st.lvar)) return 'переменная цикла в строке ' + st.line;
    for (const e of stopOwnExprs(st)) {
      let why = '';
      stopWalk(e, (n) => {
        if (why) return;
        if (n.t === 'await') { why = 'Ждать в строке ' + n.line; return; }
        if (n.t !== 'call') return;
        const args = n.args || [];
        const given = args.some((a) => { const r = a && stopChainRoot(a); return r && watched.has(r); });
        const self = args.some((a) => a && a.t === 'id' && SELF_NAMES.has(a.lname));
        const c = n.callee;
        if (c && c.t === 'member') {
          const recv = stopReceiverRoot(c.obj);
          if (recv && watched.has(recv) && !PURE_METHODS.has(c.lname)) { why = c.name + '() в строке ' + n.line; return; }
          // Структура.Свойство(Ключ, Значение) assigns its second argument.
          if ((c.lname === 'свойство' || c.lname === 'property') && args[1] && args[1].t === 'id' && roots.has(args[1].lname)) { why = c.name + '() в строке ' + n.line; return; }
          // A method of the method's own object (Запрос.УстановитьПараметр(.., Отбор)) does not change its arguments.
          if (recv && ctx.own.has(recv) && !SELF_NAMES.has(recv)) return;
          if (given) { why = 'передаётся в ' + c.name + '() в строке ' + n.line; return; }
          if (outer && (self || (recv && SELF_NAMES.has(recv)))) { why = 'вызов ' + c.name + '() в строке ' + n.line; return; }
          return;
        }
        const name = c && c.t === 'id' ? c.lname : '';
        if (PURE_FUNCTIONS.has(name)) return;
        if (given) { why = 'передаётся в ' + (c && c.name || 'вызов') + '() в строке ' + n.line; return; }
        if (outer && (self || ctx.moduleMethods.has(name))) why = 'вызов ' + (c && c.name || '') + '() в строке ' + n.line;
      });
      if (why) return why;
    }
  }
  return '';
}

// Whether evaluating the expression in the frame changes nothing.
function stopPure(node) {
  let pure = true;
  stopWalk(node, (n) => {
    if (n.t === 'await') pure = false;
    if (n.t !== 'call') return;
    const c = n.callee;
    if (c && c.t === 'id' ? !PURE_FUNCTIONS.has(c.lname) : !(c && c.t === 'member' && PURE_METHODS.has(c.lname))) pure = false;
  });
  return pure;
}

// The text of an expression to evaluate in the frame, or null: a string literal
// spanning lines does not survive the text's one line.
function stopExprText(parsed, node) {
  const raw = parsed.source.slice(node.s, node.en);
  for (const m of raw.matchAll(/"(?:[^"]|"")*"/g)) if (/\n/.test(m[0])) return null;
  return exprText(parsed, node) || null;
}

function stopLineOf(parsed, offset) {
  let starts = stopLineStarts.get(parsed);
  if (!starts) {
    starts = [0];
    const src = parsed.source;
    for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) starts.push(i + 1);
    stopLineStarts.set(parsed, starts);
  }
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1; }
  return lo + 1;
}
const stopLineStarts = new WeakMap();

// The loops of the method: { start, end } lines (КонецЦикла included).
function stopLoops(parsed, all) {
  return all.filter((x) => x.st.t === 'for' || x.st.t === 'foreach' || x.st.t === 'while')
    .map((x) => ({ start: x.st.line, end: stopLineOf(parsed, Math.max(x.st.s, x.st.en - 1)) }));
}

// The statements run between a read at line r and the stop at line f.
function stopBetween(all, loops, r, f) {
  let lo = Math.min(r, f);
  let hi = Math.max(r, f);
  for (const l of loops) {
    if ((l.start <= r && r <= l.end) || (l.start <= f && f <= l.end)) { lo = Math.min(lo, l.start); hi = Math.max(hi, l.end + 1); }
  }
  return all.filter((x) => x.st.line >= lo && x.st.line < hi).map((x) => x.st);
}

// The innermost statement whose text holds the node, or that starts the line.
function stopStatementOf(all, node) {
  let best = null;
  for (const x of all) if (x.st.s <= node.s && node.en <= x.st.en && (!best || x.st.s >= best.st.s)) best = x;
  return best;
}
function stopStatementAt(parsed, all, line) {
  let best = null;
  for (const x of all) {
    if (x.st.line > line || stopLineOf(parsed, Math.max(x.st.s, x.st.en - 1)) < line) continue;
    if (!best || x.st.s >= best.st.s) best = x;
  }
  return best;
}

// A single statement can be interpreted on a copy of the stopped frame without
// replaying the method's prefix. Blocks need their own continuation semantics.
export function statementAtStop(method, line, stop) {
  if (!stop || Number(stop.line) !== Number(line)) return null;
  const matches = stopStatements(method.body).map(x => x.st).filter(st => st.line === Number(line));
  return matches.length === 1 && ['assign', 'expr', 'return'].includes(matches[0].t) ? matches[0] : null;
}

// The questions a stop answers. probe: evaluateAt's probe (sites, node, lname,
// line, result); stop: { line }. -> { line, reason, answers: [{ question, expr,
// kind, calls }], skipped: [{ question, reason }], direct }.
function stopContextInputs(parsed, method, probe) {
  const names = new Map(), visited = new Set();
  const visit = (current, body) => {
    if (visited.has(current.lname) || visited.size >= 32) return;
    visited.add(current.lname);
    const own = stopOwnNames(current), reads = stopRoots(body);
    stopWalk(body, n => {
      if (n.t === 'id' && reads.has(n.lname) && !own.has(n.lname) && !SELF_NAMES.has(n.lname) && names.size < 32) names.set(n.lname, n.name);
      if (n.t === 'call' && n.callee?.t === 'id' && !own.has(n.callee.lname)) {
        const called = parsed.methods.get(n.callee.lname);
        if (called) visit(called, called.body);
      }
    });
  };
  const statement = stopStatements(method.body).find(x => x.st.line === Number(probe.line));
  if (statement) visit(method, [statement.st]);
  // In this frame an own name would hide the called method's outer variable.
  const entryOwn = stopOwnNames(method);
  return [...names].filter(([name]) => !entryOwn.has(name)).map(([, spelling]) => spelling);
}

export function stopPlan(parsed, method, probe, stop) {
  const f = Number(stop && stop.line);
  const out = { line: f, method: method.name, reason: '', answers: [], skipped: [], direct: null };
  if (f === Number(probe.line)) out.inputs = stopContextInputs(parsed, method, probe);
  if (!(f > method.line && f <= (method.endLine || method.line))) { out.reason = 'отладка остановлена не в этом методе'; return out; }
  const all = stopStatements(method.body);
  const loops = stopLoops(parsed, all);
  const ctx = { method, own: stopOwnNames(method), moduleMethods: new Set([...(parsed.methods || new Map()).values()].map((m) => m.lname)) };
  if (all.some((x) => x.st.t === 'goto')) { out.reason = 'в методе есть Перейти'; return out; }
  for (const [question, site] of probe.sites || []) {
    const skip = (reason) => out.skipped.push({ question, reason });
    let expr = null;
    let node = site.node;
    let reads = [...site.lines];
    let calls = false;
    if (site.kind === 'param') {
      const name = question.slice(PARAM_QUESTION.length);
      expr = name;
      node = { t: 'id', name, lname: name.toLowerCase() };
      reads = [method.line];
    } else if (site.kind === 'loop') {
      const st = site.node;
      if (st.t === 'foreach') {
        // A chain (Отбор, Запрос.Выполнить().Выгрузить()) takes the method; another expression none.
        const chain = ['id', 'member', 'index', 'call'].includes(st.coll.t);
        const coll = chain ? stopExprText(parsed, st.coll) : null;
        expr = coll && coll + '.Количество()';
        node = st.coll;
      } else if (st.t === 'for') {
        const from = stopExprText(parsed, st.from);
        const to = stopExprText(parsed, st.to);
        expr = from && to && 'Макс(0, (' + to + ') - (' + from + ') + 1)';
        node = { t: 'paren', e: [st.from, st.to] };
      } else { skip('число проходов цикла «Пока» отладчик не показывает'); continue; }
      reads = [st.line];
    } else {
      expr = node ? stopExprText(parsed, node) : null;
    }
    if (!expr) { skip('выражение нельзя вычислить в отладчике'); continue; }
    if (!node) { skip('место чтения не известно'); continue; }
    let awaits = false;
    stopWalk(node, (n) => { if (n.t === 'await') awaits = true; });
    if (awaits) { skip('выражение с Ждать'); continue; }
    calls = !stopPure(node);
    if (!reads.length) { skip('место чтения не известно'); continue; }
    const roots = stopRoots(node);
    let why = '';
    for (const r of reads) {
      why = stopHarm(stopBetween(all, loops, r, f), roots, ctx);
      if (why) break;
    }
    if (why) { skip('между строкой ' + reads[0] + ' и строкой остановки значение меняется: ' + why); continue; }
    out.answers.push({ question, expr, kind: site.kind, calls });
  }
  out.direct = stopDirect(parsed, method, probe, f, all, ctx, Number(stop.steppedFrom) || 0);
  return out;
}

// The target at the stop: { expr, calls } — the stop's statement holds the
// expression, or the stop follows the variable's line in its block, or a step
// (F10, stepped: the line it was made from) has just run the variable's
// statement; { step } — the stop is at the variable's line (its value is
// after it); else null.
function stopDirect(parsed, method, probe, f, all, ctx, stepped) {
  if (probe.node) {
    const holder = stopStatementOf(all, probe.node);
    if (!holder || holder.st.line !== f) return null;
    const expr = stopExprText(parsed, probe.node);
    return expr ? { expr, calls: !stopPure(probe.node), kind: 'expression' } : null;
  }
  if (!probe.lname || probe.result) return null;
  const at = stopStatementAt(parsed, all, probe.line);
  if (!at) return null;
  // A step over a statement with no blocks runs just it and stops at the next one run.
  const simple = !stopChildBlocks(at.st).length && at.st.t !== 'execute';
  if (simple && stepped === at.st.line && f !== at.st.line) return { expr: probe.variable || probe.lname, calls: false, kind: 'variable' };
  // The stop is at the variable's line: a statement that does not change it
  // (Возврат Т, Запрос.Текст = Т) shows its value after the line already.
  if (at.st.line === f) {
    if (!simple) return null;
    return !stopHarm([at.st], new Set([probe.lname]), ctx)
      ? { expr: probe.variable || probe.lname, calls: false, kind: 'variable' }
      : { step: true, kind: 'variable', name: probe.variable || probe.lname };
  }
  const there = all.find((x) => x.st.line === f && x.block === at.block);
  if (!there || there.index <= at.index) return null;
  const between = stopStatements(at.block.slice(at.index + 1, there.index)).map((x) => x.st);
  if (stopHarm(between, new Set([probe.lname]), ctx)) return null;
  return { expr: probe.variable || probe.lname, calls: false, kind: 'variable' };
}
