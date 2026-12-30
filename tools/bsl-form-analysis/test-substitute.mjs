// yaxunit run_module replace (2026-10-28): a test module runs against the current text of changed
// configuration modules without loading them into the infobase. YAxUnit compiles the sent text into
// an external data processor; this module appends copies of the methods on every call path from the
// test to a changed module, renamed, and points the calls of the test and of the copies at them.
//
// Followed: calls of common modules (Модуль.Метод, a global module's method by its name alone) and
// of manager modules (Справочники.X.Метод), and calls inside a module. Not followed, and reported:
// calls on values (an object's Записать, Провести — the platform calls the object module's events
// then), Выполнить / Вычислить, notifications by a method's name. A changed method reached only that
// way runs as the infobase has it.
//
// job.context picks where the copies run: server (the processor's object module) or client (its form
// module, where YAxUnit marks every method &НаКлиенте). On the client manager modules are not followed.
//
// Refused: a copy that would change what runs — a privileged common module (the copy runs without
// privileges), a common module that does not run in the context of the copies, a server call on a
// client path (its copy would run on the client), a manager module with module variables, a method an
// extension intercepts (&Вместо, &Перед, &После, &ИзменениеИКонтроль), a method with annotations of its own.
import { COLLECTIONS } from './config-index.mjs';

const DYNAMIC = /(?<![\p{L}\p{N}_.])(Выполнить|Вычислить|Execute|Eval)\s*\(/iu;
const NOTIFICATION = /Новый\s+ОписаниеОповещения\s*\(|New\s+NotifyDescription\s*\(/i;
const LIMIT = 5000;

export class SubstituteError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

// The Russian collection word of a manager module's directory (Catalogs -> Справочники).
function collectionWord(dir) {
  for (const [word, d] of Object.entries(COLLECTIONS)) if (d === dir && /[а-яё]/i.test(word)) return word.charAt(0).toUpperCase() + word.slice(1);
  return dir;
}

const CANONICAL_WORDS = {
  Documents: 'Документы', Catalogs: 'Справочники', InformationRegisters: 'РегистрыСведений', AccumulationRegisters: 'РегистрыНакопления',
  AccountingRegisters: 'РегистрыБухгалтерии', CalculationRegisters: 'РегистрыРасчета', Enums: 'Перечисления', DataProcessors: 'Обработки',
  Reports: 'Отчеты', ChartsOfCharacteristicTypes: 'ПланыВидовХарактеристик', ChartsOfAccounts: 'ПланыСчетов', ChartsOfCalculationTypes: 'ПланыВидовРасчета',
  BusinessProcesses: 'БизнесПроцессы', Tasks: 'Задачи', ExchangePlans: 'ПланыОбмена', DocumentJournals: 'ЖурналыДокументов', Constants: 'Константы',
};

// The calls of a method body or module body: { node, statementText? } in source order.
function callsOf(body) {
  const out = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const x of node) walk(x); return; }
    if (node.t === 'call') out.push(node);
    for (const [key, value] of Object.entries(node)) if (key !== 'module' && value && typeof value === 'object') walk(value);
  };
  walk(body);
  return out;
}

// The text of a method in its module's (preprocessed) source, the comment lines above it left out.
function lineStarts(source) {
  const starts = [0];
  for (let i = source.indexOf('\n'); i >= 0; i = source.indexOf('\n', i + 1)) starts.push(i + 1);
  return starts;
}

export function substituteTest(index, job) {
  const context = job.context === 'client' ? 'client' : 'server';
  const testModule = index.parseFile(job.owner || '', job.rel, context);
  if (!testModule) throw new SubstituteError('NOT_FOUND', 'The test module is not in the export: ' + job.rel);
  const replaced = new Set((job.replace || []).map((r) => (r.owner || '') + '|' + r.rel));
  if (!replaced.size) throw new SubstituteError('INVALID_ARGUMENT', 'replace: the changed modules.');

  // Modules by key owner|rel: { key, owner, rel, kind, name, ref (the text that calls it), mod, flags }.
  const modules = new Map();
  const moduleOf = (mod, kind, name, ref, rel, flags) => {
    const key = (mod.owner || '') + '|' + rel;
    if (!modules.has(key)) modules.set(key, { key, owner: mod.owner || '', rel, kind, name, ref, mod, flags });
    return modules.get(key);
  };
  const testDesc = { key: (job.owner || '') + '|' + job.rel, owner: job.owner || '', rel: job.rel, kind: 'test', name: 'test', ref: null, mod: testModule, flags: null };
  modules.set(testDesc.key, testDesc);

  const globals = [];
  for (const lname of index.commonModuleNames.keys()) {
    const flags = index.commonModuleFlags(lname);
    if (flags && flags.global) globals.push(lname);
  }
  const refusals = [];
  const refuse = (code, message) => { if (!refusals.some((r) => r.message === message)) refusals.push({ code, message }); };

  // A method of a merged module as one of ours: the base's, else an extension's own; an extension's
  // interception of a base method is noted on the target.
  const fromMerged = (merged, lname, kind, name, ref, relOf, flags) => {
    const entry = merged && merged.get(lname);
    if (!entry) return null;
    const method = entry.base || entry.ext;
    if (!method || !method.exported) return null;
    const intercepted = !!(entry.change || entry.instead.length || entry.before.length || entry.after.length);
    const desc = moduleOf(method.module, kind, name, ref, relOf, flags);
    return { desc, method, intercepted };
  };
  const common = (name, lname) => {
    const merged = index.commonModule(name, context);
    if (!merged) return null;
    const canonical = merged.name;
    return fromMerged(merged, lname, 'common', canonical, canonical, 'CommonModules/' + canonical + '/Ext/Module.bsl', index.commonModuleFlags(canonical));
  };
  const manager = (collection, objectName, lname) => {
    const dir = COLLECTIONS[collection.toLowerCase()];
    const merged = dir && index.managerModule(collection, objectName);
    if (!merged) return null;
    return fromMerged(merged, lname, 'manager', dir + '.' + objectName, (CANONICAL_WORDS[dir] || collectionWord(dir)) + '.' + objectName,
      dir + '/' + objectName + '/Ext/ManagerModule.bsl', null);
  };

  // The target of a call made in desc: { desc, method, intercepted, local } or null (platform or value).
  const resolve = (desc, call) => {
    const callee = call.callee;
    if (callee.t === 'id') {
      const own = desc.mod.methods.get(callee.lname);
      if (own) return { desc, method: own, intercepted: false, local: true };
      for (const g of globals) {
        const found = common(g, callee.lname);
        if (found) return { ...found, global: true };
      }
      return null;
    }
    if (callee.t !== 'member') return null;
    const obj = callee.obj;
    if (obj.t === 'id' && index.isCommonModule(obj.lname)) return common(obj.name, callee.lname);
    if (obj.t === 'member' && obj.obj.t === 'id' && COLLECTIONS[obj.obj.lname]) return context === 'server' ? manager(obj.obj.name, obj.name, callee.lname) : { opaque: true };
    return { opaque: true };
  };

  // The call graph from the test: nodes key#lname -> { desc, method, edges: [{ call, target }] }.
  const nodes = new Map();
  const nodeKey = (desc, method) => desc.key + '#' + method.lname;
  const opaque = [];
  const queue = [];
  const visit = (desc, method) => {
    const key = nodeKey(desc, method);
    if (nodes.has(key)) return key;
    if (nodes.size >= LIMIT) throw new SubstituteError('TOO_LARGE', 'More than ' + LIMIT + ' methods are reachable from the test.');
    const node = { key, desc, method, edges: [], targets: new Set() };
    nodes.set(key, node);
    queue.push(node);
    return key;
  };
  for (const method of testModule.methods.values()) if (!method.lname.includes('#')) visit(testDesc, method);
  while (queue.length) {
    const node = queue.shift();
    for (const call of callsOf(node.method.body)) {
      const target = resolve(node.desc, call);
      if (!target) continue;
      if (target.opaque) { opaque.push({ node, call }); continue; }
      const key = visit(target.desc, target.method);
      node.edges.push({ call, target, key });
      node.targets.add(key);
    }
  }

  // The cone: the nodes of a changed module and those that reach one.
  const changed = [...nodes.values()].filter((n) => replaced.has(n.desc.key));
  const result = { context, substituted: false, copies: [], rewrites: 0, warnings: [], refusals, reached: [] };
  if (!changed.length) {
    result.text = testModule.source;
    result.warnings.push('The test reaches no method of the replaced modules by calls the analysis follows; it runs as it is.');
    result.opaque = opaqueReport(opaque, 20);
    return result;
  }
  const callers = new Map();
  for (const n of nodes.values()) for (const t of n.targets) { if (!callers.has(t)) callers.set(t, new Set()); callers.get(t).add(n.key); }
  const cone = new Set();
  const stack = changed.map((n) => n.key);
  while (stack.length) {
    const key = stack.pop();
    if (cone.has(key)) continue;
    cone.add(key);
    for (const c of callers.get(key) || []) stack.push(c);
  }
  // A copied method keeps its module's private methods it calls: copied too.
  const copy = new Set([...cone].filter((k) => nodes.get(k).desc.kind !== 'test'));
  for (let grew = true; grew;) {
    grew = false;
    for (const key of [...copy]) for (const e of nodes.get(key).edges) {
      if (e.target.local && !e.target.method.exported && !copy.has(e.key)) { copy.add(e.key); grew = true; }
    }
  }

  // What a copy would change.
  for (const key of copy) {
    const { desc, method } = nodes.get(key);
    const where = (desc.kind === 'common' ? 'ОбщийМодуль.' : '') + desc.name + '.' + method.name;
    if (desc.kind === 'common' && desc.flags) {
      if (privileged(index, desc)) refuse('REPLACE_PRIVILEGED', where + ': the common module is privileged; its copy would run without the privileges.');
      if (context === 'server' && !desc.flags.server) refuse('REPLACE_CLIENT', where + ': the common module does not run on the server, where the copies run.');
      if (context === 'client' && !desc.flags.client)
        refuse(desc.flags.serverCall ? 'REPLACE_SERVER_CALL' : 'REPLACE_SERVER', where + (desc.flags.serverCall
          ? ': a server call on the client path; its copy would run on the client.' : ': the common module does not run on the client, where the copies run.'));
      if (desc.flags.reuse) result.warnings.push(where + ': the module reuses return values (' + desc.flags.reuse + '); the copy computes each call anew.');
    }
    if (desc.kind === 'manager' && desc.mod.vars && desc.mod.vars.length) refuse('REPLACE_MODULE_VARIABLES', where + ': the manager module has module variables a copy would not share.');
    if (method.annotations && method.annotations.length) refuse('REPLACE_ANNOTATED', where + ': the method has annotations (&' + method.annotations[0].name + ').');
  }
  for (const n of nodes.values()) for (const e of n.edges) {
    if (copy.has(e.key) && e.target.intercepted) refuse('REPLACE_INTERCEPTED', nodes.get(e.key).desc.name + '.' + e.target.method.name + ': an installed extension intercepts the method; its copy would skip the interception.');
  }
  // A server call on a client path is the cause of the refusals of the server modules past it.
  refusals.sort((x, y) => (y.code === 'REPLACE_SERVER_CALL') - (x.code === 'REPLACE_SERVER_CALL'));
  if (refusals.length) throw Object.assign(new SubstituteError(refusals[0].code, refusals.map((r) => r.message).join(' ')), { refusals });

  // Names of the copies: Подмена_<module>_<method>, unique against the test module's own.
  const taken = new Set([...testModule.methods.keys()]);
  const nameOf = new Map();
  for (const key of copy) {
    const { desc, method } = nodes.get(key);
    const base = 'Подмена_' + desc.name.replace(/[^\p{L}\p{N}_]/gu, '_') + '_' + method.name;
    let name = base;
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = base + i;
    taken.add(name.toLowerCase());
    nameOf.set(key, name);
  }

  // The rewrites of a node's calls: [{ s, en, text }] in its module's source.
  let rewrites = 0;
  const rewritesOf = (node, own) => {
    const out = [];
    for (const e of node.edges) {
      if (copy.has(e.key)) { out.push({ s: e.call.callee.s, en: e.call.callee.en, text: nameOf.get(e.key) }); rewrites++; continue; }
      // A copy calling its module's exported method by the name alone: through the module now.
      if (own && e.target.local && e.target.desc.kind !== 'test') {
        out.push({ s: e.call.callee.s, en: e.call.callee.en, text: e.target.desc.ref + '.' + e.target.method.name });
      }
    }
    return out;
  };
  const apply = (text, offset, edits) => {
    let out = text;
    for (const r of edits.sort((a, b) => b.s - a.s)) out = out.slice(0, r.s - offset) + r.text + out.slice(r.en - offset);
    return out;
  };

  const testEdits = [];
  for (const n of nodes.values()) if (n.desc === testDesc) testEdits.push(...rewritesOf(n, false));
  const copies = [];
  for (const key of copy) {
    const node = nodes.get(key);
    const { desc, method } = node;
    const source = desc.mod.source;
    const starts = desc.starts || (desc.starts = lineStarts(source));
    const from = starts[method.line - 1];
    const to = method.endLine < starts.length ? starts[method.endLine] : source.length;
    let text = source.slice(from, to);
    // Header: the new name, no Экспорт.
    const header = /^([^\S\n]*(?:(?:Асинх|Async)\s+)?(?:Процедура|Функция|Procedure|Function)\s+)([\p{L}_][\p{L}\p{N}_]*)(\s*\([^)]*\))(\s+(?:Экспорт|Export)(?![\p{L}\p{N}_]))?/iu;
    const m = header.exec(text);
    if (!m) throw new SubstituteError('REPLACE_PARSE', 'Cannot read the header of ' + desc.name + '.' + method.name);
    const headerEnd = m[0].length;
    const body = apply(text.slice(headerEnd), from + headerEnd, rewritesOf(node, true));
    text = m[1] + nameOf.get(key) + m[3] + body;
    if (DYNAMIC.test(text) || NOTIFICATION.test(text)) result.warnings.push(desc.name + '.' + method.name + ': Выполнить, Вычислить or a notification by name inside; what it calls by a name is not substituted.');
    copies.push('// ' + (desc.kind === 'common' ? 'ОбщийМодуль.' : '') + desc.name + '.' + method.name + (replaced.has(desc.key) ? ' (изменённый модуль)' : '') + '\n' + text.replace(/\s*$/, '') + '\n');
    result.copies.push({ module: desc.name, kind: desc.kind, method: method.name, as: nameOf.get(key), changed: replaced.has(desc.key) });
  }
  result.text = apply(testModule.source, 0, testEdits).replace(/\s*$/, '') + '\n\n// Подмена BSLEdit: методы с путей от теста до изменённых модулей.\n\n' + copies.join('\n');
  result.substituted = true;
  result.rewrites = rewrites;
  result.reached = changed.map((n) => n.desc.name + '.' + n.method.name);
  result.opaque = opaqueReport(opaque.filter((o) => o.node.desc.kind === 'test' || copy.has(o.node.key)), 20);
  if (result.opaque.total) result.warnings.push(result.opaque.total + ' calls on values (an object\'s Записать, Провести and the like) are on the substituted paths: what they reach runs as the infobase has it.');
  return result;
}

function privileged(index, desc) {
  const xml = index.source.read(desc.owner, 'CommonModules/' + desc.name + '.xml');
  return !!xml && /<Privileged>true<\/Privileged>/.test(xml);
}

// Calls on values, for the report: { total, items: [{ module, method, line, text }] }.
function opaqueReport(list, max) {
  return {
    total: list.length,
    items: list.slice(0, max).map(({ node, call }) => ({
      module: node.desc.kind === 'test' ? 'test' : node.desc.name, method: node.method.name, line: call.line,
      text: node.desc.mod.source.slice(call.s, Math.min(call.en, call.s + 120)),
    })),
  };
}

// The contexts a test common module runs in (its flags), each substituted on its own: { results:
// { server?, client? } }. job.contexts narrows them; a refusal in any of them refuses the run.
export function substituteTestContexts(index, job) {
  const name = /^CommonModules\/([^/]+)\//.exec(job.rel)?.[1];
  const flags = name ? index.commonModuleFlags(name) : null;
  if (!flags) throw new SubstituteError('NOT_FOUND', 'The test module is not a common module of the export: ' + job.rel);
  const own = ['server', 'client'].filter((c) => flags[c]);
  const wanted = job.contexts && job.contexts.length ? own.filter((c) => job.contexts.includes(c)) : own;
  if (!wanted.length) throw new SubstituteError('INVALID_ARGUMENT', 'context: the test module runs in ' + (own.join(', ') || 'neither the server nor the managed client') + '.');
  const results = {};
  for (const context of wanted) results[context] = substituteTest(index, { ...job, context });
  return { results };
}
