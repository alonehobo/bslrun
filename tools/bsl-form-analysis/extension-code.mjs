import { isClientMethod } from './config-index.mjs';
import { calleeKey, FormAnalyzer } from './form-interpreter.mjs';
import { EffectSummary } from './effect-summary.mjs';

// Preview the opening code that contributes extension effects. Unknown guards
// are still explored, but calculations outside the retained statements are omitted.
export function analyzeExtensionCode(index, formName, options) {
  const owners = new Set(index.source.extensions);
  const externalRoot = extensionCodeExternalRoot(index, formName);
  const extSite = name => owners.has(name.split(':')[0]) || (externalRoot && name.toLowerCase().startsWith(externalRoot));
  const entryNames = new Set(['создатьтаблицуформы', 'создатьгруппуформы', 'создатьполеформы', 'создатькнопкуформы', 'создатьдекорациюформы', 'создатькоманду', 'создатьполякнопки', 'создатьсвертываемуюгруппуформы', 'создатьскрытуюгруппу']);
  const formsUx = (module, method) => module.name === 'ФормыУХ' && entryNames.has(method.lname);
  const model = new FormAnalyzer(index, formName, options);
  if (!owners.size && !externalRoot) return { analyzer: model, report: model.report({}, {}) };
  const resolver = new EffectSummary(index, options.skipBsp);
  const entries = ['OnReadAtServer', 'OnCreateAtServer', 'OnOpen'].flatMap(event => {
    const h = model.eventHandlers(event);
    return [...h.before, h.override || h.main, ...h.after].filter(Boolean).map(name => ({ event, name }));
  });
  const visited = new Set(), graph = new Map(), direct = new Set(), aliases = new Map();
  const extensionMethods = new Set(), bodies = new Map(), copied = new Map();
  const created = new Map(); // method id -> names of the items and commands its code adds
  const methodId = m => m.module.name + ':' + m.line + ':' + m.lname;
  const methodsOf = e => e ? (e.change ? [e.change] : [...e.before, ...(e.instead.length ? [e.instead.at(-1), e.base || e.ext] : [e.base || e.ext]), ...e.after]).filter(Boolean) : [];
  const matches = (v, names) => names.includes(v);
  const extract = (n, method, env, depth = 0) => {
    if (!n || depth > 12) return;
    if (n.t === 'id') return env.get(n.lname);
    if (n.t === 'lit' && ['str', 'bool', 'num'].includes(n.v.k)) return { kind: n.v.k, value: n.v.v };
    if (n.t === 'paren') return extract(n.e, method, env, depth + 1);
    if (n.t === 'member') {
      const o = extract(n.obj, method, env, depth + 1);
      if (o?.kind === 'form') {
        if (matches(n.lname, ['элементы', 'items'])) return { kind: 'items' };
        if (matches(n.lname, ['команды', 'commands'])) return { kind: 'commands' };
      }
      if (o?.kind === 'items') return { kind: 'item', value: n.name };
    }
    if (n.t === 'call') {
      const c = n.callee;
      if (c.t === 'id' && matches(c.lname, ['тип', 'type'])) {
        const a = extract(n.args[0], method, env, depth + 1);
        if (a?.kind === 'str') return { kind: 'type', value: a.value };
      }
      if (c.t === 'member') {
        const o = extract(c.obj, method, env, depth + 1);
        const a = extract(n.args[0], method, env, depth + 1);
        if (o?.kind === 'items' && matches(c.lname, ['добавить', 'вставить', 'add', 'insert', 'найти', 'find'])) return { kind: 'item', value: a?.value };
      }
    }
    if (n.t === 'bin' && n.op === '+') {
      const l = extract(n.l, method, env, depth + 1), r = extract(n.r, method, env, depth + 1);
      if (l?.kind === 'str' && r?.kind === 'str') return { kind: 'str', value: l.value + r.value };
    }
  };
  function walk(node, visit) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(child => walk(child, visit));
      return;
    }
    visit(node);
    if (node.t === 'if') {
      for (const branch of node.branches) {
        walk(branch.cond, visit);
        const constant = branch.cond.t === 'lit' && branch.cond.v.k === 'bool';
        if (!constant || branch.cond.v.v) walk(branch.body, visit);
        if (constant && branch.cond.v.v) return;
      }
      walk(node.elseBody, visit);
      return;
    }
    for (const [key, value] of Object.entries(node)) if (key !== 'module') walk(value, visit);
  }
  function visit(module, lname, args = []) {
    const e = module?.get(lname);
    if (!e) return;
    const main = methodsOf(e);
    for (const method of main.filter(Boolean)) {
      const id = methodId(method);
      if (extSite(id)) { extensionMethods.add(method); const calls = model.replacedCalls(module, method); if (calls) copied.set(id, calls); }
      bodies.set(id, method);
      const sig = JSON.stringify([id, args.map(x => x?.kind)]);
      if (!graph.has(id)) graph.set(id, new Map());
      if (formsUx(module, method)) { direct.add(id); continue; }
      if (!aliases.has(id)) aliases.set(id, new Set());
      if (visited.has(sig)) continue;
      visited.add(sig);
      const env = new Map();
      method.params.forEach((p, i) => { if (args[i]) env.set(p.lname, args[i]); });
      if (module.kind === 'form') {
        for (const n of ['этаформа', 'этотобъект', 'thisform', 'thisobject']) env.set(n, { kind: 'form' });
        for (const n of ['элементы', 'items']) env.set(n, { kind: 'items' });
        for (const n of ['команды', 'commands']) env.set(n, { kind: 'commands' });
      }
      const nodes = [];
      walk(method.body, node => nodes.push(node));
      const bindings = new Map();
      for (const node of nodes) if (node.t === 'assign' && node.target.t === 'id') {
        const k = node.target.lname;
        const list = bindings.get(k) || [];
        list.push(node.value); bindings.set(k, list);
      }
      for (let prior = -1; env.size > prior;) {
        prior = env.size;
        for (const [k, values] of bindings) {
          if (env.has(k)) continue;
          const v = extract(values[0], method, env);
          if (v && values.every(n => JSON.stringify(extract(n, method, env)) === JSON.stringify(v))) env.set(k, v);
        }
      }
      for (const [name, o] of env) if (['form', 'items', 'commands', 'item'].includes(o?.kind)) aliases.get(id).add(name);
      for (const node of nodes) {
        if (node.t !== 'call') continue;
        const c = node.callee, a = node.args.map(x => extract(x, method, env));
        if (c.t === 'member') {
          const receiver = extract(c.obj, method, env);
          if (receiver?.kind === 'form' && c.lname === 'изменитьреквизиты') direct.add(id);
          const isInsert = matches(c.lname, ['вставить', 'insert']);
          if (matches(receiver?.kind, ['items', 'commands']) && (isInsert || matches(c.lname, ['добавить', 'add']))) {
            direct.add(id);
            const name = a[0]?.kind === 'str' ? a[0].value : null;
            if (name) { if (!created.has(id)) created.set(id, new Set()); created.get(id).add(String(name).toLowerCase()); }
          }
        }
        if (c.t !== 'id' && !a.some(x => matches(x?.kind, ['form', 'items', 'commands', 'item']))) continue;
        const target = resolver.resolve(module, c);
        if (!target) continue;
        const ctx = isClientMethod(method) ? 'client' : 'server';
        const dest = target.module.kind === 'common' && ctx === 'client' && index.commonModuleFlags(target.module.name)?.client ? index.commonModule(target.module.name, ctx) : target.module;
        const edges = graph.get(id);
        const targets = edges.get(node) || new Set();
        for (const m of methodsOf(dest?.get(target.lname))) targets.add(methodId(m));
        edges.set(node, targets);
        visit(dest, target.lname, a);
      }
    }
  }
  for (const { name } of entries) visit(model.formModule, name.toLowerCase());

  const relevant = new Set(direct);
  // Every procedure of an extension counts, not only the ones that add items: a vendor's handler
  // that calls one through &Вместо or &ИзменениеИКонтроль keeps that call.
  for (const id of graph.keys()) if (extSite(id)) { direct.add(id); relevant.add(id); }
  const extensionLane = new Set();
  for (const id of graph.keys()) if (extSite(id)) extensionLane.add(id);
  for (let size = -1; size !== extensionLane.size;) {
    size = extensionLane.size;
    for (const id of [...extensionLane]) for (const [node, targets] of graph.get(id) || []) {
      const copy = copied.get(id)?.has(calleeKey(node.callee));
      for (const target of targets) if (!copy || extSite(target)) extensionLane.add(target);
    }
  }
  // Items of the vendor's code the extensions name (a button goes to a group МодульСогласованияДокументовУХ
  // adds): the code that adds them stays.
  const named = new Set(), reads = new Set(), literals = new Set();
  const formRoots = ['объект', 'object', 'форма', 'form', 'этаформа', 'этотобъект', 'thisform', 'thisobject'];
  for (const m of extensionMethods) walk(m.body, n => {
    if (n.t === 'member') {
      named.add(n.lname);
      if (n.obj.t === 'id' ? formRoots.includes(n.obj.lname) : n.obj.t === 'member' && ['объект', 'object'].includes(n.obj.lname)) reads.add(n.lname);
    } else if (n.t === 'lit' && n.v.k === 'str') { named.add(String(n.v.v).toLowerCase()); literals.add(String(n.v.v).toLowerCase()); }
    else if (n.t === 'id' && model.model.attributes.has(n.lname)) reads.add(n.lname);
  });
  // Объект.Реквизит = … of the vendor's code, when the extensions read it: cut, it would leave them a wrong value.
  const dataWrite = target => {
    if (target?.t === 'id') return reads.has(target.lname) && model.model.attributes.has(target.lname);
    if (target?.t !== 'member' || !reads.has(target.lname)) return false;
    const o = target.obj;
    return o.t === 'id' ? formRoots.includes(o.lname) : o.t === 'member' && ['объект', 'object'].includes(o.lname);
  };
  // The vendor's code that sets up an item an extension adds (its code names the item) runs too.
  const setsUp = (id, m) => {
    let found = false;
    walk(m.body, n => {
      if (found || n.t !== 'assign') return;
      const t = n.target;
      const item = t.t === 'member' && t.obj.t === 'member' && ['элементы', 'items'].includes(t.obj.obj.lname) ? t.obj.lname : null;
      if (item && literals.has(item) && !model.model.items.has(item)) found = true;
    });
    return found;
  };
  // Methods that add items, themselves or through a call: ДобавитьГруппуЭлементов(Элементы, "Имя", …)
  // of a vendor's method gives the name to one of them.
  const adds = new Set(direct);
  for (let size = -1; size !== adds.size;) {
    size = adds.size;
    for (const [id, edges] of graph) if (!adds.has(id) && [...edges.values()].some(targets => [...targets].some(t => adds.has(t)))) adds.add(id);
  }
  const keep = new Set();
  const keepDown = id => { if (!adds.has(id) || keep.has(id)) return; keep.add(id); for (const targets of graph.get(id)?.values() || []) for (const t of targets) keepDown(t); };
  for (const [id, edges] of graph) {
    if (extensionLane.has(id)) continue;
    if ([...(created.get(id) || [])].some(x => named.has(x))) keepDown(id);
    for (const [node, targets] of edges) {
      if (!node.args.some(x => x?.t === 'lit' && x.v.k === 'str' && named.has(String(x.v.v).toLowerCase()))) continue;
      // The whole method: the item it names goes into the groups it adds beside.
      if ([...targets].some(t => direct.has(t) && !extensionLane.has(t))) keepDown(id);
    }
  }
  for (const id of direct) if (!extensionLane.has(id) && !keep.has(id)) relevant.delete(id);
  for (const [id, m] of bodies) if (!extensionLane.has(id) && !relevant.has(id) && setsUp(id, m)) relevant.add(id);
  for (let size = -1; size !== relevant.size;) {
    size = relevant.size;
    for (const [id, edges] of graph) if ([...edges.values()].some(targets => [...targets].some(t => relevant.has(t)))) relevant.add(id);
  }
  const formMutators = new Set(['добавить', 'вставить', 'установитьдействие']);
  const safeCalls = new Set(['тип', 'типзнч', 'нстр', 'стрзаменить', 'пустаястрока', 'значениезаполнено',
    'стрразделить', 'стрсоединить', 'стрнайти', 'стрдлина', 'стрначинаетсяс', 'стрзаканчиваетсяна', 'стрчисловхождений', 'стршаблон',
    'лев', 'прав', 'сред', 'сокрл', 'сокрп', 'сокрлп', 'врег', 'нрег', 'строка']);
  // Methods that only read a collection or a type description.
  const readMethods = new Set(['найти', 'find', 'количество', 'count', 'вграница', 'ubound', 'получить', 'get', 'содержиттип', 'containstype']);
  const safeTypes = new Set(['массив', 'структура', 'цвет', 'шрифт', 'описаниетипов', 'реквизитформы']);
  const nodes = n => Object.entries(n).filter(([k, v]) => k !== 'module' && v && typeof v === 'object').map(([, v]) => v);
  const walkNodes = (n, f) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(x => walkNodes(x, f)); return; }
    f(n); for (const x of nodes(n)) walkNodes(x, f);
  };
  function lhsRoot(n) {
    while (n && (n.t === 'member' || n.t === 'index')) n = n.obj;
    return n?.t === 'id' ? n.lname : null;
  }
  let scopeModule = null;
  const pureMemo = new WeakMap();
  // A function of a common module that only computes its result: a form's code reads the
  // form's name with СтроковыеФункцииКлиентСервер.РазложитьСтрокуВМассивПодстрок.
  const commonHelper = (mod, c, checking) => {
    if (c.t !== 'member' || c.obj.t !== 'id') return false;
    const target = resolver.resolve(mod, c);
    return !!target && target.module.kind === 'common' && simpleHelper(target.module, target.lname, checking);
  };
  function simpleHelper(mod, name, checking = new Set()) {
    const entry = mod?.get(name);
    const methods = methodsOf(entry);
    if (methods.length !== 1) return false;
    const m = methods[0];
    if (pureMemo.has(m)) return pureMemo.get(m);
    if (checking.has(m) || !['form', 'common'].includes(mod.kind)) return false;
    checking.add(m);
    const locals = new Set(m.params.map(p => p.lname));
    let hasBody = false;
    // Locals assigned anywhere in the body, inside Если too.
    walkNodes(m.body, n => { if (n.t === 'assign' && n.target.t === 'id') locals.add(n.target.lname); if (n.lvar) locals.add(n.lvar); });
    const qualifiedValue = n => {
      if (!n || typeof n !== 'object') return true;
      if (Array.isArray(n)) return n.every(qualifiedValue);
      if (n.t === 'call') {
        const c = n.callee;
        if (c.t === 'member') {
          // Свойство reads a local structure (its value goes to a local passed by reference).
          const own = c.obj.t === 'id' && locals.has(c.obj.lname) && ['вставить', 'добавить', 'свойство', 'property'].includes(c.lname);
          const read = readMethods.has(c.lname) && locals.has(lhsRoot(c.obj)) && qualifiedValue(c.obj);
          if (!own && !read && !(c.obj.t === 'id' && !locals.has(c.obj.lname) && commonHelper(mod, c, checking))) return false;
        } else if (c.t !== 'id' || (!safeCalls.has(c.lname) && !simpleHelper(mod, c.lname, checking))) return false;
        return n.args.every(qualifiedValue);
      }
      if (n.t === 'id' && !locals.has(n.lname) && !['видполяформы', 'положениезаголовкаэлементаформы', 'цветастиля', 'метаданные', 'metadata'].includes(n.lname)) return false;
      if (n.t === 'new' && !safeTypes.has(n.ltype)) return false;
      if (n.t === 'newdyn' || n.t === 'execute') return false;
      return nodes(n).every(qualifiedValue);
    };
    // A helper such as ЗначениеСвойства(Описание, Имя, ПоУмолчанию) returns from a branch:
    // Если whose conditions and branches are of the same kind keeps it simple.
    const qualifiedStatement = st => {
      if (st.t === 'assign' || st.t === 'return') hasBody = true;
      if (st.t === 'assign') return locals.has(lhsRoot(st.target)) && qualifiedValue(st.value);
      if (st.t === 'return') return qualifiedValue(st.value);
      if (st.t === 'if') return st.branches.every(b => qualifiedValue(b.cond) && (b.body || []).every(qualifiedStatement)) && (st.elseBody || []).every(qualifiedStatement);
      if (st.t === 'for' || st.t === 'foreach' || st.t === 'while') return [st.from, st.to, st.coll, st.cond].every(qualifiedValue) && (st.body || []).every(qualifiedStatement);
      if (st.t === 'break' || st.t === 'continue') return true;
      const e = st.expr || st.e || st.call || (st.t === 'call' ? st : null);
      return e?.t === 'call' && qualifiedValue(e);
    };
    const ok = m.body.every(qualifiedStatement) && hasBody;
    checking.delete(m); pureMemo.set(m, ok);
    return ok;
  }
  const safe = n => {
    if (!n || typeof n !== 'object') return true;
    if (Array.isArray(n)) return n.every(safe);
    if (n.t === 'call') {
      const c = n.callee;
      const local = c.t === 'id' && safeCalls.has(c.lname);
      const find = c.t === 'member' && ['найти', 'find'].includes(c.lname) && ['member', 'id'].includes(c.obj.t) && ['элементы', 'items'].includes(c.obj.lname);
      const helper = c.t === 'id' && simpleHelper(scopeModule, c.lname);
      const fields = c.t === 'member' && c.obj.t === 'id' && c.obj.lname === 'формыух' && c.lname === 'параметрыполявводапоумолчанию';
      // Описание.Свойство("Заголовок"): a structure the code passed in says which properties it sets.
      const has = c.t === 'member' && c.obj.t === 'id' && ['свойство', 'property'].includes(c.lname);
      // ИменаДокументов().Найти(ИмяОбъекта), МассивИмениФормы.Количество().
      const read = c.t === 'member' && readMethods.has(c.lname);
      if (!local && !find && !helper && !fields && !has && !read && !commonHelper(scopeModule, c)) return false;
    }
    if (n.t === 'new' && !safeTypes.has(n.ltype)) return false;
    if (n.t === 'newdyn' || n.t === 'await') return false;
    if (n.t === 'id' && ['регистрысведений', 'документы'].includes(n.lname)) return false;
    return nodes(n).every(safe);
  };
  let nextGuard = 0;
  function condition(n) {
    if (safe(n)) return n;
    if (n.t === 'bin' && ['и', 'или', 'and', 'or'].includes(String(n.op).toLowerCase())) return { ...n, l: condition(n.l), r: condition(n.r) };
    if (n.t === 'paren') return { ...n, e: condition(n.e) };

    return { ...n, t: 'id', name: 'НеизвестноеУсловие', lname: 'неизвестноеусловие' + (++nextGuard) };
  }
  const markLive = (n, live) => walkNodes(n, x => { if (x.t === 'id') live.add(x.lname); });
  function block(body, live, creation, uiVariables) {
    const kept = [];
    for (let i = body.length - 1; i >= 0; i--) {
      const st = body[i];
      if (st.t === 'if') {
        const outgoing = new Set(live), incoming = new Set(outgoing);
        const slice = b => {
          const branchLive = new Set(outgoing);
          const r = block(b || [], branchLive, creation, uiVariables);
          for (const x of branchLive) incoming.add(x);
          return r;
        };
        const branches = st.branches.map(b => ({ ...b, body: slice(b.body) })), elseBody = slice(st.elseBody);
        if (!branches.some(x => x.body.length) && !elseBody.length) { continue; }
        for (const b of branches) {
          b.cond = condition(b.cond);
          markLive(b.cond, incoming);
        }
        for (const x of incoming) live.add(x);
        kept.push({ ...st, branches, elseBody }); continue;
      }
      if (['for', 'foreach', 'while', 'try'].includes(st.t)) {
        const inner = new Set(live);
        const body = block(st.body, inner, creation, uiVariables);
        const except = st.except ? block(st.except, inner, creation, uiVariables) : undefined;
        if (!body.length && !except?.length) { continue; }
        const range = [st.from, st.to, st.coll, st.cond];
        if (!range.every(safe)) { continue; }
        for (const n of range) markLive(n, inner);
        for (const x of inner) live.add(x);
        kept.push({ ...st, body, ...(except ? { except } : {}) }); continue;
      }
      if (st.t === 'return' && safe(st.value)) { markLive(st.value, live); kept.push(st); continue; }
      const target = st.t === 'assign' ? st.target : null;
      const expr = st.t === 'assign' ? st.value : st.expr || st.e || st.call || (st.t === 'call' ? st : null);
      const c = expr?.callee;
      const creates = creation(expr);
      const property = target?.t === 'member' && (uiVariables.has(lhsRoot(target)) || live.has(lhsRoot(target))) && lhsRoot(target) !== 'форма';
      const action = c?.t === 'member' && uiVariables.has(lhsRoot(c.obj)) && formMutators.has(c.lname) && expr.args.every(safe);
      const dataMutation = c?.t === 'member' && live.has(lhsRoot(c.obj)) && ['вставить', 'добавить', 'очистить'].includes(c.lname) && expr.args.every(safe);
      // ЗаполнитьЗначенияСвойств(НоваяГруппа, Образец, "Отображение"): the new item made like another.
      const filled = c?.t === 'id' && ['заполнитьзначениясвойств', 'fillpropertyvalues'].includes(c.lname) && uiVariables.has(lhsRoot(expr.args[0])) && expr.args.every(safe);
      const needed = target?.t === 'id' && live.has(target.lname);
      if (!(creates || action || filled || dataMutation || ((property || needed || dataWrite(target)) && safe(expr)))) {
        // Written, but with a value the cut does not compute.
        if (dataWrite(target)) kept.push({ ...st, value: { t: 'id', name: 'НеизвестноеЗначение', lname: 'неизвестноезначение' + (++nextGuard), line: st.line } });
        continue;
      }
      if (target?.t === 'id') live.delete(target.lname);
      else if (target) markLive(target, live);
      markLive(expr, live);
      kept.push(st);
    }
    return kept.reverse();
  }

  const rootsSet = new Set(entries.flatMap(h => methodsOf(model.formModule?.get(h.name.toLowerCase())).map(methodId)));
  const analyzer = model;
  const invoke = analyzer.invokeMethod;
  const slicedBodies = new Map();
  const wrappers = new Set(['вывестиреквизит', 'вывестикоманду', 'добавитьэлементформы', 'добавитьреквизит', 'определитьэлементформы']);
  const extensionWrapper = (module, method) => module.kind === 'common' && owners.has(method.module.owner) && wrappers.has(method.lname) && relevant.has(methodId(method));
  // The extensions' own code runs whole, with everything it calls: only the vendor's handlers are cut
  // (a list of statements worth keeping would lose whatever it does not name).
  const ownCode = method => owners.has(method.module.owner) || (externalRoot && extSite(methodId(method)));
  let passthrough = 0;
  analyzer.invokeMethod = function(module, method, args, formCtx, cont, line) {
    // ПродолжитьВызов of an &Вместо handler of the form: the vendor's code again, cut as such.
    // So is what an extension's copy of the vendor's code calls just as the original did.
    if (passthrough && !method.isFunc && !ownCode(method) && ((this.proceeding && module.kind === 'form') || this.copiedCall(this.frame, module, method))) {
      const outer = passthrough;
      passthrough = 0;
      try { return this.invokeMethod(module, method, args, formCtx, cont, line); } finally { passthrough = outer; }
    }
    if (passthrough || ownCode(method) || formsUx(module, method) || extensionWrapper(module, method) || simpleHelper(module, method.lname) || (module.name === 'ФормыУХ' && method.lname === 'параметрыполявводапоумолчанию')) {
      passthrough++; try { const r = invoke.call(this, module, method, args, formCtx, cont, line); return method.isFunc && !method.isAsync ? this.force(r) : r; } finally { passthrough--; }
    }
    const id = methodId(method);
    if (!relevant.has(id) && !rootsSet.has(id)) { return { k: 'unknown', text: method.name + '(...)' }; }
    let selected = slicedBodies.get(method);
    if (!selected) {
      const ui = new Set(aliases.get(id) || []);
      const calls = graph.get(id);
      const shapes = c => {
        if (c?.t !== 'member') return false;
        const root = lhsRoot(c.obj);
        if (!ui.has(root)) return false;
        const target = c.obj.lname;
        return c.lname === 'изменитьреквизиты' || ((target === 'элементы' || target === 'команды' || root === target) && ['добавить', 'вставить'].includes(c.lname));
      };
      const creation = n => n?.t === 'call' && (shapes(n.callee) || [...(calls?.get(n) || [])].some(x => relevant.has(x)));
      walkNodes(method.body, n => { if (n.t === 'assign' && n.target.t === 'id' && creation(n.value)) ui.add(n.target.lname); });
      scopeModule = module;
      selected = { ...method, body: block(method.body, new Set(), creation, ui) };
      slicedBodies.set(method, selected);
    }
    return invoke.call(this, module, selected, args, formCtx, cont, line);
  };
  analyzer.runObjectFilling = () => { };
  analyzer.functionalOptionEffects = () => { };


  const report = analyzer.run();
  report.effects = extensionCodeEffects(index, formName, report.effects);
  return { analyzer, report };
}

function extensionCodeExternalRoot(index, formName) {
  const dir = index.source.external && index.formDir(formName);
  return dir ? dir.split('/').slice(0, 2).join('/').toLowerCase() + '/' : '';
}

export function extensionCodeEffects(index, formName, effects, existing = {}) {
  const owners = new Set(index.source.extensions);
  const externalRoot = extensionCodeExternalRoot(index, formName);
  const fromExtension = effect => effect.byExtension ?? ([effect.at, effect.via].some(at => at && (owners.has(at.owner) || (!at.owner && externalRoot && at.rel?.toLowerCase().startsWith(externalRoot)))) || owners.has(effect.origin));
  const items = new Map(effects.filter(e => e.op === 'addItem').map(e => [e.name.toLowerCase(), e]));
  const customItems = new Set(existing.items || []);
  const customCommands = new Set(existing.commands || []);
  for (const effect of effects) {
    if (!fromExtension(effect)) continue;
    if (effect.op === 'addItem') {
      let name = effect.name.toLowerCase();
      // Up to the groups the vendor's code adds: the item needs them. A group of Form.xml stays the vendor's.
      while (name && items.has(name) && !customItems.has(name)) {
        customItems.add(name);
        name = items.get(name)?.parent?.toLowerCase();
      }
    } else if (effect.op === 'addCommand') customCommands.add(effect.name.toLowerCase());
  }
  return effects.filter(effect => {
    if (effect.op === 'addItem') return customItems.has(effect.name.toLowerCase());
    if (effect.op === 'addCommand') return customCommands.has(effect.name.toLowerCase());
    return fromExtension(effect) || customItems.has(effect.item?.toLowerCase()) || customCommands.has(effect.command?.toLowerCase());
  });
}
