// Static summary: can a method change what it is given (the form, an item, a
// collection)? A parameter taints the variables derived from it; the method
// has an effect when it assigns a property of a tainted value, calls a
// mutating method on it, or passes it to a callee that has an effect. A call
// through an unresolved object with a tainted argument counts as an effect.
// The interpreter does not enter calls without an effect: nothing deeper can
// add an attribute, an item or change a property of the form.
import { COLLECTIONS } from './config-index.mjs';
import { GLOBAL_FUNCTIONS } from './bsl-builtins.mjs';
import { preprocess } from './bsl-parser.mjs';
import { isBspFormModule } from './bsp-adapter.mjs';

// Форма.ПодключитьОбработчикОжидания runs a method of the form later: as good as a change.
const MUTATORS = new Set(['добавить', 'add', 'вставить', 'insert', 'переместить', 'move', 'удалить', 'delete', 'очистить', 'clear',
  'изменитьреквизиты', 'changeattributes', 'установитьдействие', 'setaction', 'установитьзначениепараметра', 'setparametervalue',
  'загрузить', 'load', 'сдвинуть', 'shift', 'загрузитьколонку', 'loadcolumn', 'подключитьобработчикожидания', 'attachidlehandler']);
const MUTATING_BUILTINS = new Set(['заполнитьзначениясвойств', 'fillpropertyvalues']);

// What reaches outside the infobase (reachesOutside).
const OUTSIDE_TYPES = new Set(['httpсоединение', 'httpconnection', 'ftpсоединение', 'ftpconnection', 'интернетпочта', 'internetmail',
  'wsпрокси', 'wsproxy', 'wsопределения', 'wsdefinitions', 'comобъект', 'comobject', 'файловыйпоток', 'filestream',
  'записьтекста', 'textwriter', 'чтениетекста', 'textreader', 'файл', 'file', 'zipfilewriter', 'записьzipфайла', 'чтениеzipфайла', 'zipfilereader',
  'httpзапрос', 'httprequest', 'защищенноесоединениеopenssl', 'opensslsecureconnection', 'менеджеркриптографии', 'cryptomanager']);
const OUTSIDE_FUNCTIONS = new Set(['выполнить', 'execute', 'вычислить', 'eval', 'запуститьприложение', 'runapp', 'командасистемы', 'system',
  'подключитьвнешнююкомпоненту', 'attachaddin', 'установитьвнешнююкомпоненту', 'installaddin', 'удалитьфайлы', 'deletefiles',
  'копироватьфайл', 'filecopy', 'переместитьфайл', 'movefile', 'создатькаталог', 'createdirectory', 'найтифайлы', 'findfiles',
  'установитьбезопасныйрежим', 'setsafemode']);
const OUTSIDE_MEMBERS = new Set(['фоновыезадания.выполнить', 'backgroundjobs.execute', 'регламентныезадания.создатьрегламентноезадание',
  'scheduledjobs.createscheduledjob']);

// Admission to automatic execution in the base is deliberately narrower than
// interpretation. An unresolved receiver/function is not evidence of purity.
// Only these local values and query operations are verified here; expand this
// table with a regression proving both the receiver and its operation are safe.
const BASE_TYPES = new Map();
const BASE_METHODS = new Map();
function baseType(names, methods) {
  const aliases = names.split('|');
  for (const name of aliases) BASE_TYPES.set(name, aliases[0]);
  const members = new Map();
  for (const [names, result] of methods) for (const name of names.split('|')) members.set(name, result);
  BASE_METHODS.set(aliases[0], members);
}
baseType('запрос|query', [['установитьпараметр|setparameter', 'scalar'], ['выполнить|execute', 'queryresult'], ['выполнитьпакет|executebatch', 'массив']]);
baseType('queryresult', [['пустой|isempty', 'scalar'], ['выбрать|select', 'selection'], ['выгрузить|unload', 'таблицазначений']]);
baseType('selection', [['следующий|next', 'scalar'], ['количество|count', 'scalar'], ['сбросить|reset', 'scalar']]);
baseType('массив|array|фиксированныймассив|fixedarray', [['добавить|add|вставить|insert|удалить|delete|очистить|clear|установить|set', 'scalar'], ['количество|count|вграница|ubound', 'scalar'], ['получить|get|найти|find', 'value']]);
baseType('структура|structure|фиксированнаяструктура|fixedstructure|соответствие|map|фиксированноесоответствие|fixedmap', [['вставить|insert|удалить|delete|очистить|clear', 'scalar'], ['свойство|property|количество|count', 'scalar'], ['получить|get', 'value']]);
baseType('таблицазначений|valuetable', [['количество|count|итог|total', 'scalar'], ['найти|find|получить|get', 'value'], ['найтистроки|findrows', 'массив']]);
baseType('описаниетипов|typedescription', [['содержиттип|containstype', 'scalar'], ['типы|types', 'массив']]);
// Built on first use: bsl-builtins.mjs reaches this module through mocks.mjs → form-interpreter.mjs,
// so GLOBAL_FUNCTIONS is not initialized yet while this module loads.
let baseGlobals = null;
const BASE_GLOBAL_NAMES = ['строка', 'string', 'число', 'number', 'дата', 'date', 'тип', 'type', 'типзнч', 'typeof',
  'значениезаполнено', 'valueisfilled', 'формат', 'format', 'нстр', 'nstr', 'получитьфункциональнуюопцию', 'getfunctionaloption',
  'предопределенноезначение', 'predefinedvalue', 'описаниеошибки', 'errordescription'];
const isBaseGlobal = name => (baseGlobals ??= new Set([...Object.keys(GLOBAL_FUNCTIONS), ...BASE_GLOBAL_NAMES])).has(name);

// Parsed modules are immutable identities. Shared parse-cache invalidation
// creates a new identity; WeakMap entries cannot keep old modules alive.
const externalCompilationMemo = new WeakMap();

// The values each variable of a method body is assigned, in the order of the code.
// Parsed bodies are shared between analyses (the parse cache), and so is this.
const assignmentsMemo = new WeakMap();
function bodyAssignments(body) {
  if (!body || typeof body !== 'object') return new Map();
  let assigned = assignmentsMemo.get(body);
  if (assigned) return assigned;
  assigned = new Map();
  const gather = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.t === 'assign' && n.target.t === 'id') {
      if (!assigned.has(n.target.lname)) assigned.set(n.target.lname, []);
      assigned.get(n.target.lname).push(n.value);
    }
    for (const k in n) if (k !== 'module' && n[k] && typeof n[k] === 'object') gather(n[k]);
  };
  gather(body);
  assignmentsMemo.set(body, assigned);
  return assigned;
}

export class EffectSummary {
  constructor(index, skipBsp) {
    this.skipBsp = skipBsp;
    this.index = index;
    this.memo = new Map();
    this.active = new Map(); // methods being computed -> their place on the stack
    this.low = Infinity;     // the lowest such place the current computation leaned on
  }

  // entry: MergedModule entry for (module, lname)
  // A method met again while it is computed answers «no effect» for now; a
  // «no effect» that leaned on such an answer of a caller is not kept, since
  // the caller may still turn out to have one (mutual recursion).
  mayAffect(module, lname, depth = 0) {
    const key = module.name + '.' + lname;
    const at = this.active.get(key);
    if (at !== undefined) { this.low = Math.min(this.low, at); return false; }
    if (this.memo.has(key)) return this.memo.get(key);
    if (depth > 16) return true;
    const index = this.active.size;
    this.active.set(key, index);
    const outerLow = this.low;
    this.low = Infinity;
    let result = false;
    try {
      const e = module.get(lname);
      const methods = e ? [e.base, e.ext, e.change, ...e.before, ...e.after, ...e.instead].filter(Boolean) : [];
      result = methods.length === 0;
      for (const m of methods) if (!result && this.methodAffects(module, m, depth)) result = true;
    } finally {
      this.active.delete(key);
    }
    const low = this.low;
    this.low = Math.min(outerLow, low);
    if (result || low >= index) this.memo.set(key, result);
    return result;
  }

  methodAffects(module, method, depth) {
    const tainted = new Set(method.params.map((p) => p.lname));
    const rootOf = (n) => {
      while (n && (n.t === 'member' || n.t === 'index' || n.t === 'paren' || (n.t === 'call' && n.callee.t === 'member'))) {
        n = n.t === 'call' ? n.callee.obj : n.t === 'paren' ? n.e : n.obj;
      }
      return n && n.t === 'id' ? n.lname : null;
    };
    const isTainted = (n) => { const r = rootOf(n); return r != null && tainted.has(r); };
    // A value built from a tainted one carries it: Новый Структура("Форма", Форма), ?(..), А + Б.
    const carries = (n) => {
      if (!n || typeof n !== 'object') return false;
      if (n.t === 'id') return tainted.has(n.lname);
      if (n.t === 'new' || n.t === 'call') return n.args.some(carries) || (n.t === 'call' && carries(n.callee));
      if (n.t === 'tern') return carries(n.a) || carries(n.b);
      if (n.t === 'bin') return carries(n.l) || carries(n.r);
      if (n.t === 'paren' || n.t === 'await') return carries(n.e);
      if (n.t === 'member' || n.t === 'index') return carries(n.obj);
      return false;
    };
    let effect = false;
    const callAffects = (call) => {
      const taintedArgs = call.args.some((a) => a && (a.t === 'new' ? carries(a) : isTainted(a)));
      const c = call.callee;
      if (c.t === 'member' && isTainted(c.obj) && MUTATORS.has(c.lname)) return true;
      if (c.t === 'id' && MUTATING_BUILTINS.has(c.lname) && call.args[0] && isTainted(call.args[0])) return true;
      if (!taintedArgs) return false;
      const callee = this.resolve(module, c);
      if (callee === undefined) return false;     // a platform function: reads only
      if (callee === null) return true;            // unresolved object: assume it may
      return this.mayAffect(callee.module, callee.lname, depth + 1);
    };
    // Passes until no variable gets tainted: one tainted late (in a loop) is
    // seen by the uses before it.
    for (let size = -1; size !== tainted.size && !effect;) {
      size = tainted.size;
      const visit = (node) => {
        if (effect || !node || typeof node !== 'object') return;
        if (Array.isArray(node)) { for (const x of node) visit(x); return; }
        if (node.t === 'assign') {
          if (node.target.t !== 'id' && isTainted(node.target)) { effect = true; return; }
          if (node.target.t === 'id' && carries(node.value)) tainted.add(node.target.lname);
        }
        if (node.t === 'foreach' && isTainted(node.coll)) tainted.add(node.lvar);
        if (node.t === 'call' && callAffects(node)) { effect = true; return; }
        for (const k in node) if (k !== 'module' && node[k] && typeof node[k] === 'object') visit(node[k]);
      };
      visit(method.body);
    }
    return effect;
  }

  // Can a method reach outside the infobase (the network, files, programs,
  // external components, background jobs)? A transaction rolled back does not
  // undo those, so the base does not run such a function for the analysis.
  // Unverified operations count as outside too: rollback cannot establish
  // their safety. Only resolved calls and the admitted platform subset run.
  reachesOutside(module, lname, depth = 0) {
    const key = module.name + '.' + lname;
    const memo = this.outsideMemo || (this.outsideMemo = new Map());
    const active = this.outsideActive || (this.outsideActive = new Map());
    const at = active.get(key);
    if (at !== undefined) { this.outsideLow = Math.min(this.outsideLow, at); return false; }
    if (memo.has(key)) return memo.get(key);
    if (depth > 40 || active.size > 400) return true;
    const index = active.size;
    active.set(key, index);
    const outerLow = this.outsideLow === undefined ? Infinity : this.outsideLow;
    this.outsideLow = Infinity;
    let result = false;
    try {
      const e = module.get(lname);
      const methods = e ? [e.base, e.ext, e.change, ...e.before, ...e.after, ...e.instead].filter(Boolean) : [];
      result = methods.length === 0;
      for (const m of methods) {
        const body = m.body; // force lazy parsing before trusting the summary
        if (m.parseError || m.module.errors.length || !this.sameExternalCompilation(m.module) || (!result && this.bodyReachesOutside(module, body, depth))) result = true;
      }
    } finally {
      active.delete(key);
    }
    const low = this.outsideLow;
    this.outsideLow = Math.min(outerLow, low);
    if (result || low >= index) memo.set(key, result);
    return result;
  }

  sameExternalCompilation(parsed) {
    // COM executes the external-connection compilation, not the server AST.
    // Until that compilation has its own checked call graph, differing code
    // cannot inherit a server summary (it may hide file/network operations).
    if (parsed.oneCompilation) return true;
    if (!externalCompilationMemo.has(parsed)) {
      const owner = parsed.owner || '';
      const rel = owner ? parsed.name.slice(owner.length + 1) : parsed.name;
      const raw = this.index.source.read(owner, rel);
      const source = raw == null ? null : raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
      externalCompilationMemo.set(parsed, source !== null && preprocess(source, 'server') === preprocess(source, 'external'));
    }
    return externalCompilationMemo.get(parsed);
  }

  bodyReachesOutside(module, body, depth) {
    // What the body assigns to its variables: of the code alone, so kept per body
    // and gathered only when a type is asked.
    let assigned = null;
    const assignedOf = () => assigned || (assigned = bodyAssignments(body));
    const typeOf = (n, seen = new Set()) => {
      if (!n) return null;
      if (n.t === 'paren') return typeOf(n.e, seen);
      if (n.t === 'new') return BASE_TYPES.get(n.ltype) || null;
      if (n.t === 'id' && assignedOf().has(n.lname) && !seen.has(n.lname)) {
        const next = new Set([...seen, n.lname]);
        const types = assigned.get(n.lname).map((v) => typeOf(v, next));
        return types.length && types.every((t) => t && t === types[0]) ? types[0] : null;
      }
      if (n.t === 'call' && n.callee.t === 'member') return BASE_METHODS.get(typeOf(n.callee.obj, seen))?.get(n.callee.lname) || null;
      return null;
    };
    let found = false;
    const visit = (node) => {
      if (found || !node || typeof node !== 'object') return;
      if (Array.isArray(node)) { for (const x of node) visit(x); return; }
      if ((node.t === 'new' && (OUTSIDE_TYPES.has(node.ltype) || !BASE_TYPES.has(node.ltype))) || node.t === 'newdyn') { found = true; return; }
      if (node.t === 'call') {
        const c = node.callee;
        if (c.t === 'id' && OUTSIDE_FUNCTIONS.has(c.lname)) { found = true; return; }
        if (c.t === 'member' && c.obj.t === 'id' && OUTSIDE_MEMBERS.has(c.obj.lname + '.' + c.lname)) { found = true; return; }
        const callee = this.resolve(module, c);
        if (callee && this.reachesOutside(callee.module, callee.lname, depth + 1)) { found = true; return; }
        if (!callee && !(c.t === 'id' ? isBaseGlobal(c.lname) : c.t === 'member' && BASE_METHODS.get(typeOf(c.obj))?.has(c.lname))) { found = true; return; }
      }
      if (node.t === 'assign' && node.target.t !== 'id' && !BASE_METHODS.has(typeOf(node.target.obj))) { found = true; return; }
      // Выполнить(...) is a statement of its own.
      if (node.t === 'execute') { found = true; return; }
      for (const k in node) if (k !== 'module' && node[k] && typeof node[k] === 'object') visit(node[k]);
    };
    visit(body);
    return found;
  }

  // -> { module, lname } | null (unresolved object) | undefined (platform function)
  resolve(module, callee) {
    if (callee.t === 'id') {
      const e = module.get(callee.lname);
      return e ? { module, lname: callee.lname } : undefined;
    }
    if (callee.t !== 'member') return null;
    const obj = callee.obj;
    if (obj.t === 'id') {
      if (this.skipBsp && isBspFormModule(obj.lname)) return null;
      if (this.index.isCommonModule(obj.lname)) {
        const m = this.index.commonModule(obj.lname);
        return m ? { module: m, lname: callee.lname } : null;
      }
      return null;
    }
    if (obj.t === 'member' && obj.obj.t === 'id' && COLLECTIONS[obj.obj.lname]) {
      const m = this.index.managerModule(obj.obj.name, obj.name);
      return m && m.get(callee.lname) ? { module: m, lname: callee.lname } : undefined;
    }
    return null;
  }
}
