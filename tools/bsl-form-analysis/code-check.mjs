// Errors of the platform a module's code meets, without running 1C: each
// method is run by the interpreter in its strict mode with its parameters
// unknown; a property, a method or an iterator of a primitive value, a string
// in a condition, a type mismatch in a comparison, an index out of an array, a
// conversion that fails — what 1C raises at run time — is listed with the
// conditions of the path it is on. The step after BSL LS and before running
// the code on data.
import { evaluateAt, moduleOf } from './query-from-code.mjs';

// job: { rel, owner ('' or an extension), methods ([names]; all when empty), mocks,
//        deep (also the errors met in the methods called, with the caller's values),
//        budget (the analyzer's step limits, evaluateAt; the default ones when absent) }
// -> { methods: [{ name, line, error }], errors: [{ message, module, path, line,
//      method, conds, handled, warning, from }] } — from: the methods whose run met it;
//      warning: a mistake 1C does not raise (an Обещание compared without Ждать).
export function checkModule(index, { rel, owner = '', methods = [], mocks = null, deep = false, budget = null }) {
  const mod = moduleOf(index, rel);
  if (!mod) throw new Error('Модуль не поддерживается: ' + rel);
  const parsed = owner ? mod.exts.find((x) => x.owner === owner) : mod.base;
  if (!parsed) throw new Error('Нет текста модуля: ' + rel);
  const wanted = new Set(methods.map((m) => String(m).toLowerCase()));
  const list = [...parsed.methods.values()].filter((m) => !wanted.size || wanted.has(m.lname));
  const errors = new Map();
  const runs = [];
  for (const m of list) {
    let r;
    try {
      r = evaluateAt(index, { rel, owner, line: m.line, variable: m.name, mocks, check: true, budget });
    } catch (err) {
      runs.push({ name: m.name, line: m.line, error: String((err && err.message) || err) });
      continue;
    }
    // An error the method raises to its caller is the platform's (recorded) or the code's own ВызватьИсключение.
    // A failure of the analysis itself (not of the code: no «{Модуль(строка)}») is shown even with errors found.
    runs.push({ name: m.name, line: m.line, error: r.error && (r.incomplete || !r.errors.length || !/^\{/.test(r.error)) ? r.error : '' });
    for (const e of r.errors) {
      if (!deep && !e.top) continue;
      const key = e.module + '|' + e.line + '|' + e.message;
      const was = errors.get(key);
      if (!was) errors.set(key, { ...e, from: [m.name] });
      else {
        if (!was.from.includes(m.name)) was.from.push(m.name);
        // On every path of one run: on every path.
        if (was.conds.length && !e.conds.length) was.conds = [];
        was.handled = was.handled && e.handled;
      }
    }
  }
  const sorted = [...errors.values()].sort((a, b) => (a.module === b.module ? a.line - b.line : a.module < b.module ? -1 : 1));
  return { methods: runs, errors: sorted, parseErrors: parsed.errors.map((e) => ({ ...e, path: parsed.name })) };
}

// A line of the report: «Модуль(строка) [Метод]: сообщение — при: условия; обработано».
export function errorLine(e) {
  return e.module + '(' + e.line + ')' + (e.method ? ' [' + e.method + ']' : '') + ': ' + (e.warning ? 'предупреждение: ' : '') + e.message
    + (e.conds.length ? ' — при: ' + e.conds.join('; ') : '')
    + (e.handled ? ' (в Попытка)' : '');
}
