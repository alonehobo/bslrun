// Conservative JS backend for closed, effect-free BSL function graphs.
// Values stay unboxed for safe integers/strings/booleans. Decimal operations
// and platform builtins use the same runtime as the interpreter. A guard
// failure may rerun the graph only because all its external effects are banned.
import { decOp, decCompare, decNeg, decValue, TableRow } from './bsl-builtins.mjs';
import { BSL_STRING_FAST, BSL_STRING_MISS, BSL_STRING_UNARY } from './bsl-strings.mjs';

const COMPILED_CACHE = new WeakMap();
const COMPILED_UNDEF = Object.freeze({ k: 'undef' });
const COMPILED_NULL = Object.freeze({ k: 'null' });
const COMPILED_BUILTINS = new Set(('строка string число number стрдлина strlen врег upper нрег lower сокрлп trimall сокрл triml сокрп trimr '
  + 'стрзаменить strreplace пустаястрока isblankstring лев left прав right сред mid стрразделить strsplit стрсоединить strconcat '
  + 'стрначинаетсяс strstartswith стрзаканчиваетсяна strendswith цел int окр round мин min макс max абс abs булево boolean '
  + 'прочитатьjson readjson записатьjson writejson заполнитьзначениясвойств fillpropertyvalues копироватьданныеформы copyformdata значениевданныеформы valuetoformdata данныеформывзначение formdatatovalue '
  + 'тип type типзнч typeof формат format дата date год year месяц month день day час hour минута minute секунда second '
  + 'началогода begofyear началоквартала begofquarter началомесяца begofmonth началонедели begofweek началодня begofday '
  + 'конецгода endofyear конецквартала endofquarter конецмесяца endofmonth конецнедели endofweek конецдня endofday добавитьмесяц addmonth '
  + 'деньнедели dayofweek деньгода dayofyear неделягода weekofyear началочаса begofhour конецчаса endofhour началоминуты begofminute конецминуты endofminute '
  + 'трег title символ char кодсимвола charcode стршаблон strtemplate стрнайти strfind найти find стрсравнить strcompare '
  + 'стрчислострок strlinecount стрполучитьстроку strgetline стрчисловхождений stroccurrencecount значениезаполнено valueisfilled нстр nstr '
  + 'описаниеошибки errordescription информацияобошибке errorinfo краткоепредставлениеошибки brieferror descriptionerror '
  + 'подробноепредставлениеошибки detailederror descriptionerrorinfo '
  + 'pow sqrt exp log log10 sin cos tan asin acos atan побитовоеи bitand побитовоене bitnot побитовоеили bitor '
  + 'побитовоеисключительноеили bitxor побитовыйсдвигвлево bitshiftleft побитовыйсдвигвправо bitshiftright').split(' '));
const COMPILED_CONSTRUCTORS = new Set(('массив array фиксированныймассив fixedarray структура structure фиксированнаяструктура fixedstructure '
  + 'соответствие map фиксированноесоответствие fixedmap таблицазначений valuetable деревозначений valuetree списокзначений valuelist '
  + 'записьjson jsonwriter чтениеjson jsonreader параметрызаписиjson jsonwritersettings текстовыйдокумент textdocument '
  + 'записьxml xmlwriter параметрызаписиxml xmlwritersettings описаниетипов typedescription квалификаторычисла numberqualifiers '
  + 'квалификаторыстроки stringqualifiers квалификаторыдаты datequalifiers').split(' '));
const COMPILED_OBJECT_METHODS = new Set(('добавить add вставить insert удалить delete очистить clear установить set получить get найти find '
  + 'количество count вграница ubound индекс indexof свойство property свернуть groupby сортировать sort итог total найтипозначению findbyvalue '
  + 'найтистроки findrows скопировать copy выгрузить unload загрузить load выгрузитьколонку unloadcolumn загрузитьколонку loadcolumn '
  + 'заполнитьзначения fillvalues сдвинуть move выбратьстроку chooseitem получитьродителя parent выгрузитьзначения unloadvalues '
  + 'загрузитьзначения loadvalues заполнитьпометки fillchecks сортироватьпозначению sortbyvalue сортироватьпопредставлению sortbypresentation '
  + 'установитьстроку setstring закрыть close прочитать read записатьзначение writevalue записатьимясвойства writepropertyname '
  + 'записатьначалообъекта writestartobject записатьконецобъекта writeendobject записатьначаломассива writestartarray записатьконецмассива writeendarray '
  + 'записатьбезобработки writeraw записатьначалоэлемента writestartelement записатьконецэлемента writeendelement записатьтекст writetext '
  + 'записатьатрибут writeattribute записатьобъявлениеxml writexmldeclaration получитьтекст gettext установитьтекст settext '
  + 'добавитьстроку addline получитьстроку getline количествострок linecount удалитьстроку deleteline вставитьстроку insertline '
  + 'типы types содержиттип containstype привестизначение adjustvalue').split(' '));
const COMPILED_GLOBALS = new Set(['символы', 'chars', 'направлениепоиска', 'searchdirection', 'использованиепереносастрок', 'uselinefeed', 'экранированиесимволовjson', 'jsoncharsescape', 'допустимыйзнак', 'allowedsign', 'направлениесортировки', 'sortdirection', 'режимокругления', 'roundmode', 'частидаты', 'datefractions']);

const COMPILED_OPERATORS = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '%': 'mod', '=': 'eq', '<>': 'ne', '<': 'lt', '>': 'gt', '<=': 'le', '>=': 'ge' };
const COMPILED_LOOP_LIMIT = 100000;
const NBSP = String.fromCharCode(160);
// A safe integer as 1C writes it into a string: digit groups by a non-breaking space
// (numberText of mocks.mjs for an integer).
function compiledIntText(n) {
  const s = String(n < 0 ? -n : n);
  if (s.length <= 3) return n < 0 ? '-' + s : s;
  let out = s.slice(0, s.length % 3 || 3);
  for (let i = out.length; i < s.length; i += 3) out += NBSP + s.slice(i, i + 3);
  return n < 0 ? '-' + out : out;
}

class CompiledDeclined extends Error {}
// An exception of BSL in compiled code: description, text, the call (its
// arguments) that raised it and whether it was raised outside Исключение.
class CompiledRaise {
  constructor(error, errorText, at, refs, errorInfo) { this.errorInfo = errorInfo; this.error = error; this.errorText = errorText; this.at = at; this.refs = refs; }
}

const COMPILED_NO_REFS = Object.freeze([]);
// Builtins the bridge's interpreter gives in place (directBuiltin).
const COMPILED_DIRECT_BUILTINS = new Set(['записатьjson', 'writejson', 'прочитатьjson', 'readjson']);

function compiledCloneInput(value, seen) {
  if (!value || typeof value !== 'object') {
    if (typeof value === 'function') throw new CompiledDeclined('callable input');
    return value;
  }
  if (seen.has(value)) return seen.get(value);
  if (seen.size >= 100000) throw new CompiledDeclined('input graph size');
  const descriptors=Object.getOwnPropertyDescriptors(value);
  if(Object.values(descriptors).some(d=>d.get||d.set))throw new CompiledDeclined('accessor input');
  if (value.k && (!['num','str','bool','undef','null','date','type','typedesc','enum','array','struct','rec'].includes(value.k)
    || value.ofData || value.ofItem || value.open || value.qs || value.query || value.dcsType)) throw new CompiledDeclined('unknown or external input');
  if (value.k === 'rec' && !COMPILED_CONSTRUCTORS.has(String(value.type).toLowerCase())) throw new CompiledDeclined('resource input');
  if ((value.cond && value.cond.length) || (value.conds || []).some(c=>c&&c.length)) throw new CompiledDeclined('conditional input');
  if (value instanceof Map) {
    const copy = new Map(); seen.set(value,copy);
    for (const [key,v] of value)copy.set(compiledCloneInput(key,seen),compiledCloneInput(v,seen));return copy;
  }
  if (value instanceof Uint8Array) { const copy=value.slice();seen.set(value,copy);return copy; }
  const proto=Object.getPrototypeOf(value);
  if(!Array.isArray(value) && proto!==Object.prototype && proto!==null && proto!==TableRow.prototype)throw new CompiledDeclined('opaque input');
  const copy=Array.isArray(value)?[]:proto===TableRow.prototype?new TableRow(undefined,undefined,value.srcEffect):Object.create(proto);seen.set(value,copy);
  // A row's table is not its own property: the clone's row is in the clone's table.
  if(proto===TableRow.prototype)copy.owner=compiledCloneInput(value.owner,seen);
  for(const [name,descriptor] of Object.entries(descriptors)){
    if(name==='length'&&Array.isArray(value))continue;
    if(descriptor.get||descriptor.set)throw new CompiledDeclined('accessor input');
    Object.defineProperty(copy,name,{...descriptor,value:compiledCloneInput(descriptor.value,seen)});
  }
  return copy;
}

// Decimals of compiled operators carry only their digits (decOp lazy); a value
// leaving the compiled code gets its double here.
function compiledBox(v) {
  if (v === undefined) return COMPILED_UNDEF;
  if (typeof v === 'number') return { k: 'num', v: v === 0 ? 0 : v };
  if (typeof v === 'string') return { k: 'str', v };
  if (typeof v === 'boolean') return { k: 'bool', v };
  if (v.k === 'num' && v.v === undefined) {
    decValue(v);
    if (!Number.isFinite(v.v)) throw new CompiledDeclined('non-finite number');
  }
  return v;
}
// An operand of the decimal runtime: digits suffice, no double is computed.
function compiledOperand(v) {
  return typeof v === 'number' ? { k: 'num', v: v === 0 ? 0 : v } : v;
}
const COMPILED_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const COMPILED_KINDS = new Set(['num', 'str', 'bool', 'undef', 'null', 'date', 'type', 'typedesc', 'enum', 'array', 'struct', 'rec', 'global']);
// A number value as the compiled code holds it.
function compiledNumber(v) {
  if (v.v !== undefined && !Number.isFinite(v.v)) throw new CompiledDeclined('non-finite number');
  // A decimal whose digits make a safe integer (14 / 7) is that integer.
  if (v.d !== undefined) return v.s === 0 && v.d <= COMPILED_SAFE && v.d >= -COMPILED_SAFE ? Number(v.d) : v;
  return Number.isSafeInteger(v.v) ? v.v : v;
}
function compiledUnbox(v) {
  if (!v || !COMPILED_KINDS.has(v.k)) throw new CompiledDeclined('unknown value');
  if (v.k === 'num') return compiledNumber(v);
  if (v.k === 'str' || v.k === 'bool') return v.v;
  if (v.k === 'undef') return undefined;
  return v.k === 'null' ? COMPILED_NULL : v;
}

// No user names or source substrings are evaluated. The generated program has
// only f0/v0/t0 identifiers, a constant pool, and this closed runtime context.
function compiledPlan(module, root, resolveModule, dependencies, inputTypes) {
  if (module.kind !== 'common' || !module.base || module.exts.length) throw new CompiledDeclined('module context or extensions');
  if (module.base.body.length) throw new CompiledDeclined('module initialization');
  const methods = new Map(), constants = [], sites = [], builtins = [];
  // Constants are unboxed once per run (K = R.K), not at every evaluation.
  const literal = value => { const i = constants.length; constants.push(value); return `K[${i}]`; };
  const addSite = (node,context) => { const i = sites.length; sites.push({ ...node, compiledContext: context }); return i; };
  const functionFor = (method, currentModule = module) => {
    if (methods.has(method)) return methods.get(method).name;
    if (currentModule.kind !== 'common' || !currentModule.base || currentModule.exts.length || currentModule.base.body.length) throw new CompiledDeclined('callee context or module initialization');
    if (method.isAsync || method.parseError || method.isFunc && !method.body.length) throw new CompiledDeclined('async or invalid body');
    if (methods.size >= 64) throw new CompiledDeclined('function graph size');
    const record = { name: `f${methods.size}`, source: '', slots: new Map(), method, module: currentModule };
    methods.set(method, record);
    const context={ method, module:currentModule },site=node=>addSite(node,context);
    const globals=new Set(currentModule.base.vars.map(v=>v.lname)),parameters=new Set(method.params.map(p=>p.lname));
    const checkLocal=name=>{if(globals.has(name)&&!parameters.has(name))throw new CompiledDeclined('module state access');};
    const slot = lname => {
      if (!record.slots.has(lname)) record.slots.set(lname, `v${record.slots.size}`);
      return record.slots.get(lname);
    };
    const assigned = new Set();
    const scan = block => { for (const st of block) {
      if (st.t === 'assign' && st.target.t === 'id') { slot(st.target.lname); assigned.add(st.target.lname); }
      if (st.t === 'var') st.names.forEach(n => slot(n.toLowerCase()));
      if (st.t === 'for' || st.t === 'foreach') { slot(st.lvar); assigned.add(st.lvar); }
      if (st.body) scan(st.body);
      if (st.branches) st.branches.forEach(b => scan(b.body));
      if (st.elseBody) scan(st.elseBody);
      if (st.except) scan(st.except);
    } };
    method.params.forEach(p => slot(p.lname)); scan(method.body);
    assigned.forEach(checkLocal);
    const reference = node => {
      if (!node) return 'null';
      if (node.t === 'id' && record.slots.has(node.lname)) return `R.reference(()=>${slot(node.lname)},x=>${slot(node.lname)}=x)`;
      if (node.t === 'member') return `R.propertyReference(()=>${expr(node.obj)},${site(node)})`;
      if (node.t === 'index') return `R.indexReference(()=>${expr(node.obj)},()=>${expr(node.index)},${site(node)})`;
      return 'null';
    };
    const expr = node => {
      if (!node) return 'undefined';
      switch (node.t) {
        case 'lit':
          if (!['num', 'str', 'bool', 'undef', 'null', 'date'].includes(node.v.k)) throw new CompiledDeclined('literal type');
          return literal(node.v);
        case 'id':
          checkLocal(node.lname);
          if (!record.slots.has(node.lname)) {
            if (COMPILED_GLOBALS.has(node.lname)) return `R.global(${site(node)})`;
            throw new CompiledDeclined('non-local identifier');
          }
          return slot(node.lname);
        case 'paren': return `(${expr(node.e)})`;
        case 'un':
          if (node.op === 'not') return `!R.truth(${expr(node.e)},${site(node)})`;
          if (node.op === '-') return `R.neg(${expr(node.e)},${site(node)})`;
          return `R.unary(${JSON.stringify(node.op)},${expr(node.e)},${site(node)})`;
        case 'bin':
          if (node.op === 'and' || node.op === 'or') return `(R.truth(${expr(node.l)},${site(node.l)}) ${node.op === 'and' ? '&&' : '||'} R.truth(${expr(node.r)},${site(node)}))`;
          if (!COMPILED_OPERATORS[node.op]) throw new CompiledDeclined('binary operator');
          return `R.${COMPILED_OPERATORS[node.op]}(${expr(node.l)},${expr(node.r)},${site(node)})`;
        case 'tern': return `(R.truth(${expr(node.c)},${site(node.c)})?${expr(node.a)}:${expr(node.b)})`;
        case 'index': return `R.index(${expr(node.obj)},${expr(node.index)},${site(node)})`;
        case 'member': return `R.member(${expr(node.obj)},${site(node)})`;
        case 'new':
          if (!COMPILED_CONSTRUCTORS.has(node.ltype)) throw new CompiledDeclined('constructor outside isolated set');
          return `R.construct(${site(node)},[${node.args.map(n => n ? expr(n) : 'R.omitted').join(',')}])`;
        case 'call': {
          if (node.awaited) throw new CompiledDeclined('async call');
          const argList = node.args.map(n => n ? expr(n) : 'R.omitted'), args = `[${argList.join(',')}]`;
          const refs = (params = null) => `[${node.args.map((n,i)=>params && params[i] && params[i].byVal ? 'null' : reference(n)).join(',')}]`;
          let targetModule = currentModule, target = null;
          if (node.callee.t === 'id') target = currentModule.base.methods.get(node.callee.lname);
          else if (node.callee.t === 'member' && node.callee.obj.t === 'id' && !record.slots.has(node.callee.obj.lname) && resolveModule) {
            checkLocal(node.callee.obj.lname);
            targetModule = resolveModule(node.callee.obj.name);
            dependencies.set(node.callee.obj.name, targetModule && targetModule.base);
            target = targetModule && targetModule.base && targetModule.base.methods.get(node.callee.lname);
            if (!target || !target.exported) throw new CompiledDeclined('external method missing or not exported');
          } else if (node.callee.t === 'member') {
            if (!COMPILED_OBJECT_METHODS.has(node.callee.lname)) throw new CompiledDeclined('object method outside isolated set');
            return `R.method(${expr(node.callee.obj)},${site(node)},${args},${['свойство','property'].includes(node.callee.lname) ? refs() : '[]'})`;
          } else throw new CompiledDeclined('call target');
          if (target) {
            if (!target.isFunc && !node.statement) throw new CompiledDeclined('procedure in expression');
            const fn = functionFor(target, targetModule), bound = refs(target.params);
            // A call of this module without references: nothing to bind, no budget of its own.
            if (node.callee.t === 'id' && !/R\./.test(bound)) return `${fn}(${args},[])`;
            return `R.call(${fn},${args},${bound},${site(node)})`;
          }
          const name = node.callee.lname;
          if (!COMPILED_BUILTINS.has(name)) throw new CompiledDeclined('builtin outside pure set');
          const i = builtins.length; builtins.push({ name, stringCall:BSL_STRING_FAST.get(name), unary:BSL_STRING_UNARY.get(name), node:{...node,compiledContext:context} });
          if (BSL_STRING_UNARY.has(name) && node.args.length === 1 && node.args[0]) return `R.su(${i},${argList[0]})`;
          return `R.builtin(${i},${args}${['копироватьданныеформы','copyformdata','значениевданныеформы','valuetoformdata'].includes(name)?','+refs():''})`;
        }
        default: throw new CompiledDeclined('expression ' + node.t);
      }
    };
    let temp = 0, inExcept = 0;
    const block = (body, loopLabel = '') => {
      const parts = body.map(st => {
      const tick = 'R.step();';
      switch (st.t) {
        case 'assign':
          if (st.target.t === 'member') return tick + `R.setMember(${expr(st.target.obj)},${site(st.target)},${expr(st.value)});`;
          if (st.target.t === 'index') return tick + `R.setIndex(${expr(st.target.obj)},${expr(st.target.index)},${expr(st.value)},${site(st.target)});`;
          if (st.target.t !== 'id') throw new CompiledDeclined('assignment target');
          return tick + `${slot(st.target.lname)}=${expr(st.value)};`;
        case 'var': st.names.forEach(n=>checkLocal(n.toLowerCase()));return tick+st.names.map(n=>`${slot(n.toLowerCase())}=undefined;`).join('');
        case 'return': return tick + `{const out=${expr(st.value)};done=true;return out;}`;
        case 'expr': return tick + expr(st.e) + ';';
        case 'label': return tick;
        case 'goto': return tick + `R.jump(${literal({k:'str',v:st.llabel})});`;
        // Попытка in JS: the body runs inside the analyzer's try depth (a missing
        // field raises there); an exception of BSL (R.caught) runs Исключение with
        // its description; refusals, jumps and Возврат/Прервать pass through.
        case 'try': {
          const scope = `t${temp++}`, error = `t${temp++}`, body = block(st.body, loopLabel);
          inExcept++; const handler = block(st.except, loopLabel); inExcept--;
          return tick + `{const ${scope}=R.tryEnter();let ${error}=null;try{${body}}catch(x){${error}=R.caught(x,a);}finally{R.tryLeave(${scope});}`
            + `if(${error}){R.exceptEnter(${scope},${error});try{${handler}}finally{R.exceptLeave(${scope});}}}`;
        }
        // Raised in Исключение, the exception is the outer Попытка's before the method
        // ends: by-reference parameters do not go back (raisedIn), its text stays (caught).
        case 'raise': return tick+`R.raise(${site(st)},[${st.args.map(n=>n?expr(n):'R.omitted').join(',')}],a,${inExcept ? 'false' : 'true'});`;
        case 'if': return tick + st.branches.map((b, i) => `${i ? 'else ' : ''}if(R.truth(${expr(b.cond)},${site(b.cond)})){${block(b.body, loopLabel)}}`).join('')
          + (st.elseBody ? `else{${block(st.elseBody, loopLabel)}}` : '');
        case 'for': {
          const from = `t${temp++}`, to = `t${temp++}`, n = `t${temp++}`, v = slot(st.lvar), label = `L${temp++}`;
          return tick + `{let ${from}=${expr(st.from)},${to}=${expr(st.to)},${n}=0;${v}=${from};`
            + `${label}:for(;(${n}++<${COMPILED_LOOP_LIMIT}||R.loopOver())&&R.forLe(${v},${to});${v}=R.inc(${v})){${block(st.body, label)}}}`;
        }
        case 'while': {
          const n = `t${temp++}`, label = `L${temp++}`;
          return tick + `{let ${n}=0;${label}:while(R.truth(${expr(st.cond)},${site(st.cond)})){if(${n}++>=${COMPILED_LOOP_LIMIT})R.loopOver();${block(st.body, label)}}}`;
        }
        case 'foreach': {
          const items = `t${temp++}`, n = `t${temp++}`, v = slot(st.lvar), label = `L${temp++}`;
          return tick + `{const ${items}=R.iterate(${expr(st.coll)},${site(st)});${label}:for(let ${n}=0;${n}<${items}.items.length;${n}++){${v}=R.item(${items}.items,${n});${block(st.body, label)}}}`;
        }
        case 'break': case 'continue':
          if (!loopLabel) throw new CompiledDeclined('loop control outside loop');
          return tick + st.t + ' ' + loopLabel + ';';
        default: throw new CompiledDeclined('statement ' + st.t);
      }
      });
      if (!body.some(st => st.t === 'label')) return parts.join('\n');
      const pc = `t${temp++}`, label = `G${temp++}`, labels = body.map(st => st.t === 'label' ? st.lname : null);
      return `{let ${pc}=0;${label}:while(${pc}<${parts.length}){try{switch(${pc}){${parts.map((part,i)=>`case ${i}:{${part}${pc}=${i+1};continue ${label};}`).join('')}}}catch(jump){const at=R.jumpTarget(jump,${JSON.stringify(labels)});if(at<0)throw jump;${pc}=at;}}}`;
    };
    const defaults = method.params.map(p => p.def ? expr(p.def) : 'undefined');
    const body = block(method.body);
    // Every local is initialized to Неопределено, including a read before assignment.
    const locals = [...record.slots.values()].map(v => `${v}=undefined`).join(',');
    const params = method.params.map((p, i) => `${slot(p.lname)}=a.length>${i}&&a[${i}]!==R.omitted?a[${i}]:${defaults[i]};`).join('');
    const refs = method.params.map((p,i)=>p.byVal?'':`if(p[${i}])p[${i}].set(${slot(p.lname)});`).join('');
    // By-reference parameters go back on a return, and, as the analyzer does, on
    // an exception the method's own ВызватьИсключение raised (not a platform error
    // or one of a call it made).
    const raised = refs ? `catch(e){if(R.raisedIn(e,a)){${refs}}throw e;}` : '';
    record.source = `function ${record.name}(a,p){R.enter();let done=false;${locals ? 'let ' + locals + ';' : ''}try{${params}${body}\ndone=true;return undefined;}${raised}finally{if(done){${refs}}R.leave();}}`;
    return record.name;
  };
  const entry = functionFor(root);
  const source = '"use strict";\nconst K=R.K;\n' + [...methods.values()].map(m => m.source).join('\n') + `\nreturn ${entry}(A,[]);`;
  // Failure under a CSP that prohibits code generation also selects the interpreter.
  const invoke = new Function('R', 'A', source);
  const ir = compiledInferTypes(methods, root, inputTypes, dependencies);
  return { invoke, constants, sites, builtins, methods: methods.size, source, dependencies, ir };
}

// Flow-sensitive local facts and a fixed point across the closed call graph.
// Facts describe a conservative set of types, never license unchecked numeric
// arithmetic. Runtime guards remain mandatory for overflow and mutable fields.
function compiledInputType(value) {
  if (!value) return 'unknown';
  const descriptors=Object.getOwnPropertyDescriptors(value),kind=descriptors.k && descriptors.k.value;
  if(!kind)return 'unknown';
  return kind === 'num' ? !descriptors.d && descriptors.v && Number.isSafeInteger(descriptors.v.value) ? 'int' : 'decimal' : kind;
}
function compiledInferTypes(records, root, inputs, dependencies) {
  const union = (...sets) => new Set(sets.flatMap(s => [...(s || [])]));
  const single = t => new Set([t]);
  const merge = (map, key, types) => map.set(key, union(map.get(key), types));
  const targetOf = (record, node) => {
    if (node.callee.t === 'id') return records.get(record.module.base.methods.get(node.callee.lname));
    if (node.callee.t === 'member' && node.callee.obj.t === 'id' && !record.slots.has(node.callee.obj.lname)) {
      const base = dependencies.get(node.callee.obj.name); return base && records.get(base.methods.get(node.callee.lname));
    }
    return null;
  };
  for (const r of records.values()) { r.argumentTypes = r.method.params.map(() => new Set()); r.returnTypes = new Set(); r.localTypes = new Map(); r.finalParams = []; }
  inputs.forEach((type,i)=>{if(records.get(root).argumentTypes[i]) records.get(root).argumentTypes[i].add(type);});
  let passes = 0;
  const fingerprint = () => JSON.stringify([...records.values()].map(r=>[r.argumentTypes.map(s=>[...s].sort()),[...r.returnTypes].sort(),[...r.localTypes].map(([k,s])=>[k,[...s].sort()]) ]));
  for (; passes < 32; passes++) {
    const before = fingerprint();
    for (const record of records.values()) {
      const local = new Map(), returns = new Set();
      const expression = (node, state) => {
        if (!node) return single('undef');
        switch (node.t) {
          case 'lit': return single(compiledInputType(node.v));
          case 'id': return state.get(node.lname) || single('unknown');
          case 'paren': return expression(node.e, state);
          case 'new': node.args.forEach(n=>expression(n,state)); return single(node.ltype);
          case 'member': expression(node.obj,state); return single('unknown');
          case 'index': expression(node.obj,state); expression(node.index,state); return single('unknown');
          case 'un': return node.op === 'not' ? single('bool') : expression(node.e,state);
          case 'tern': expression(node.c,state); return union(expression(node.a,state),expression(node.b,state));
          case 'bin': {
            const a = expression(node.l,state), b = expression(node.r,state);
            if (['=','<>','<','>','<=','>=','and','or'].includes(node.op)) return single('bool');
            if (node.op === '+' && a.size === 1 && a.has('str')) return single('str');
            if (a.has('date') || b.has('date')) return node.op === '-' && a.has('date') && b.has('date') ? single('int') : single('date');
            return a.size === 1 && a.has('int') && b.size === 1 && b.has('int') && node.op !== '/' ? new Set(['int','decimal']) : single('decimal');
          }
          case 'call': {
            const args = node.args.map(n=>expression(n,state)), target = targetOf(record,node);
            if (target) {
              target.method.params.forEach((p,i)=>{
                if(args[i])target.argumentTypes[i]=union(target.argumentTypes[i],args[i]);
                if(!p.byVal && node.args[i] && node.args[i].t==='id' && target.finalParams[i]) state.set(node.args[i].lname,union(state.get(node.args[i].lname),target.finalParams[i]));
              });
              return target.method.isFunc ? target.returnTypes : single('undef');
            }
            const name=node.callee.lname;
            if (node.callee.t==='member') return /^(количество|count|индекс|indexof|итог|total)$/.test(name)?single('decimal'):single('unknown');
            if (/^(тип|type|типзнч|typeof)$/.test(name)) return single('type');
            if (/^(стрразделить|strsplit)$/.test(name)) return single('array');
            if (/^(булево|boolean|пустаястрока|isblankstring|значениезаполнено|valueisfilled|стрначинаетсяс|strstartswith|стрзаканчиваетсяна|strendswith)$/.test(name)) return single('bool');
            if (/^(дата|date|начало|begof|конец|endof|добавитьмесяц|addmonth)/.test(name)) return single('date');
            if (/^(число|number|стрдлина|strlen|стрнайти|strfind|найти|find|цел|int|окр|round|мин|min|макс|max|pow|sqrt|год|year|месяц|month|день|day|час|hour|минута|minute|секунда|second|кодсимвола|charcode)$/.test(name)) return single('decimal');
            if (/^(строка|string|сокрлп|trimall|сокрл|triml|сокрп|trimr|врег|upper|нрег|lower|трег|title|символ|char|лев|left|прав|right|сред|mid|стрзаменить|strreplace|стрсоединить|strconcat|стршаблон|strtemplate|формат|format|нстр|nstr|стрполучитьстроку|strgetline)$/.test(name))return single('str');
            return single('unknown');
          }
          default: return single('unknown');
        }
      };
      const block = (body,state) => { for(const st of body) {
        switch(st.t){
          case 'assign': {const type=expression(st.value,state);if(st.target.t==='id')state.set(st.target.lname,type);else expression(st.target,state);break;}
          case 'expr': expression(st.e,state);break;
          case 'return': for(const t of expression(st.value,state))returns.add(t);break;
          case 'if': {
            const branches=st.branches.map(b=>{expression(b.cond,state);return block(b.body,new Map(state));});
            branches.push(st.elseBody?block(st.elseBody,new Map(state)):state);
            for(const name of record.slots.keys())state.set(name,union(...branches.map(b=>b.get(name))));break;
          }
          case 'for': case 'foreach': case 'while': {
            const loopState=new Map(state);
            if(st.t==='for'){const from=expression(st.from,state);expression(st.to,state);loopState.set(st.lvar,from);}
            if(st.t==='foreach'){expression(st.coll,state);loopState.set(st.lvar,single('unknown'));}
            if(st.t==='while')expression(st.cond,state);
            block(st.body,loopState);for(const name of record.slots.keys())state.set(name,union(state.get(name),loopState.get(name)));break;
          }
          case 'try': {const a=block(st.body,new Map(state)),b=block(st.except,new Map(state));for(const name of record.slots.keys())state.set(name,union(a.get(name),b.get(name)));break;}
        }
        for(const [name,type]of state)merge(local,name,type);
      } return state; };
      const state=new Map([...record.slots.keys()].map(k=>[k,single('undef')]));
      record.method.params.forEach((p,i)=>state.set(p.lname,record.argumentTypes[i].size?record.argumentTypes[i]:expression(p.def,state)));
      block(record.method.body,state);
      record.returnTypes=returns.size?returns:single('undef');record.localTypes=local;
      record.finalParams=record.method.params.map(p=>state.get(p.lname));
    }
    if(fingerprint()===before)break;
  }
  return { passes:passes+1, methods:[...records.values()].map(r=>({ name:r.module.name+'.'+r.method.name,
    parameters:r.method.params.map((p,i)=>({name:p.name,types:[...r.argumentTypes[i]].sort(),byValue:p.byVal})),
    locals:[...r.localTypes].map(([name,types])=>({name,slot:r.slots.get(name),types:[...types].sort()})),returns:[...r.returnTypes].sort() })) };
}

function compiledRuntime(plan, options, callBuiltin, platform) {
  let steps = 0, depth = 0;
  const budgets=[];
  const maxSteps = options.maxSteps ?? 1000000;
  const limit=()=>Math.min(maxSteps,...budgets);
  // The step check of every statement compares with one number; budgets of
  // calls into other modules change it only when they are entered and left.
  // A deadline makes it stop every CLOCK_STEPS as well, to look at the clock.
  const CLOCK_STEPS = 100_000, deadline = options.deadline || 0;
  const hard = () => (budgets.length ? limit() : maxSteps);
  let stepLimit = maxSteps;
  const relimit = () => { stepLimit = deadline ? Math.min(hard(), steps + CLOCK_STEPS) : hard(); };
  const overLimit = () => {
    if (steps > hard()) throw new CompiledDeclined('step budget');
    if (Date.now() > deadline) throw new CompiledDeclined('time limit');
    relimit();
  };
  if (deadline && Date.now() > deadline) throw new CompiledDeclined('time limit');
  relimit();
  const owned = new WeakSet();
  const adopt = value => {
    // A string of an array or a structure is its text (compiledUnbox).
    if (value !== null && typeof value === 'object' && value.k === 'str') return value.v;
    const v = compiledUnbox(value);
    if (v && typeof v === 'object') owned.add(v);
    return v;
  };
  // Primitive values go to the analyzer, which raises for them as it does (strict).
  const isObject = value => value !== null && typeof value === 'object';
  // An owned object stays owned: the last one checked needs no look-up (Части[0], Части[1]...).
  let lastOwned = null;
  const requireOwned = value => {
    if (value === lastOwned && value !== null) return;
    if (!value || typeof value !== 'object' || !owned.has(value)) throw new CompiledDeclined('external object');
    lastOwned = value;
  };
  const boxArg = v => v === runtime.omitted ? null : compiledBox(v);
  // The bridge's interpreter: plain collections' fields, methods and indices in
  // place (its fieldGet, directMethod...); what it declines goes the full way.
  let directRuntime = null;
  const direct = () => directRuntime || (directRuntime = platform('direct'));
  const invoke = (op, i, values = [], refs = []) => {
    if (!platform) throw new CompiledDeclined('platform bridge unavailable');
    if (!refs.some(Boolean)) return adopt(platform(op, plan.sites[i], values.map(boxArg)));
    refs.forEach((r, n) => { if (r) r.initial = values[n]; });
    return adopt(platform(op, plan.sites[i], values.map(v => v === runtime.omitted ? null : compiledBox(v)), refs.map(r=>r?{set:v=>r.set(adopt(v))}:null)));
  };
  const numeric = v => typeof v === 'number' || v && v.k === 'num';
  const box = compiledBox;
  const compare = (a, b) => {
    if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : a > b ? 1 : 0;
    if (!numeric(a) || !numeric(b)) throw new CompiledDeclined('comparison types');
    return decCompare(compiledOperand(a), compiledOperand(b));
  };
  const runtime = {
    omitted: Object.freeze({ omitted: true }),
    K: null,
    input(v) { const boxed=compiledBox(v); if(boxed && typeof boxed==='object' && ['array','struct','rec'].includes(boxed.k))invoke('normalizeInput',undefined,[v]);return adopt(boxed); },
    reference(get, set) { return { get, set }; },
    propertyReference(getObject, i) {
      const r = { set(value) { if (runtime.same(value, r.initial)) return; runtime.setMember(getObject(), i, value); } }; return r;
    },
    indexReference(getObject, getKey, i) {
      const r = { set(value) { if (runtime.same(value, r.initial)) return; runtime.setIndex(getObject(), getKey(), value, i); } }; return r;
    },
    same(a, b) { return a === b || numeric(a) && numeric(b) && compare(a, b) === 0; },
    bind(values, refs) { refs.forEach((r,n)=>{if(r)r.initial=values[n];}); return refs; },
    call(fn, args, refs, i) {
      runtime.bind(args,refs);
      const external=plan.sites[i] && plan.sites[i].callee.t==='member';
      if(external&&platform){
        const override=platform('intrinsic',plan.sites[i],args.map(v=>v===runtime.omitted?null:compiledBox(v)),refs.map(r=>r?{set:v=>r.set(adopt(v))}:null));
        if(override.provided)return adopt(override.value);
      }
      if(external&&!options.full){budgets.push(steps+(depth>3?(options.nestedCallSteps??100000):(options.callSteps??250000)));relimit();}
      try{return fn(args,refs);}finally{if(external&&!options.full){budgets.pop();relimit();}}
    },
    jump(label) { throw { compiledJump: true, label }; },
    jumpTarget(error, labels) { return error && error.compiledJump ? labels.indexOf(error.label) : -1; },
    step() { if (++steps > stepLimit) overLimit(); },
    enter() { if (++depth > (options.full ? options.maxDepth : Math.min((options.maxDepth ?? 40) + 1, 41))) throw new CompiledDeclined('call depth'); },
    leave() { depth--; },
    loopOver() { if (options.full) return true; throw new CompiledDeclined('loop limit'); },
    // A value that is no Булево: the analyzer converts it or raises at the condition (i).
    truth(v, i) {
      if(typeof v==='boolean')return v;
      if(typeof v==='number')return v!==0;
      if(v&&v.k==='num')return v.d!==undefined?v.d!==0n:v.v!==0;
      return invoke('truth',i,[v]);
    },
    forLe(v, end) { return typeof v === 'number' && typeof end === 'number' ? v <= end : compare(v, end) <= 0; },
    inc(v) { return typeof v === 'number' && v < Number.MAX_SAFE_INTEGER ? v + 1 : runtime.binary('+', v, 1); },
    // Operators: safe integers and strings in place, everything else by binary below.
    // A JS number here is always a safe integer (compiledUnbox), so a sum or a
    // difference within the safe range is exact, and so is a product that stays in it.
    add(a, b, i) {
      if (typeof a === 'number') { if (typeof b === 'number') { const r = a + b; if (r <= Number.MAX_SAFE_INTEGER && r >= -Number.MAX_SAFE_INTEGER) return r; } }
      else if (typeof a === 'string') {
        if (typeof b === 'string') return a + b;
        if (typeof b === 'number' && Number.isSafeInteger(b)) return a + compiledIntText(b);
      }
      return runtime.arith('+', a, b, i);
    },
    sub(a, b, i) {
      if (typeof a === 'number' && typeof b === 'number') { const r = a - b; if (r <= Number.MAX_SAFE_INTEGER && r >= -Number.MAX_SAFE_INTEGER) return r; }
      return runtime.arith('-', a, b, i);
    },
    mul(a, b, i) {
      if (typeof a === 'number' && typeof b === 'number') { const r = a * b; if (Number.isSafeInteger(r)) return r === 0 ? 0 : r; }
      return runtime.arith('*', a, b, i);
    },
    mod(a, b, i) {
      if (typeof a === 'number' && typeof b === 'number' && b !== 0) { const r = a % b; return r === 0 ? 0 : r; }
      return runtime.arith('%', a, b, i);
    },
    div(a, b, i) {
      if (typeof a === 'number' && typeof b === 'number' && b !== 0 && a % b === 0) { const r = a / b; return r === 0 ? 0 : r; }
      return runtime.arith('/', a, b, i);
    },
    // Primitives of one JS type compare by identity (numbers, strings, booleans, Неопределено).
    eq(a, b, i) { return typeof a === typeof b && typeof a !== 'object' ? a === b : runtime.binary('=', a, b, i); },
    ne(a, b, i) { return typeof a === typeof b && typeof a !== 'object' ? a !== b : runtime.binary('<>', a, b, i); },
    lt(a, b, i) { return typeof a === 'number' && typeof b === 'number' ? a < b : runtime.binary('<', a, b, i); },
    gt(a, b, i) { return typeof a === 'number' && typeof b === 'number' ? a > b : runtime.binary('>', a, b, i); },
    le(a, b, i) { return typeof a === 'number' && typeof b === 'number' ? a <= b : runtime.binary('<=', a, b, i); },
    ge(a, b, i) { return typeof a === 'number' && typeof b === 'number' ? a >= b : runtime.binary('>=', a, b, i); },
    neg(v, i) { return typeof v === 'number' ? (v === 0 ? 0 : -v) : runtime.unary('-', v, i); },
    binary(op, a, b, i) {
      if (op === '=' || op === '<>') {
        if (typeof a === 'boolean' && numeric(b) || typeof b === 'boolean' && numeric(a)) return invoke('binary', i, [a,b]);
        const eq = numeric(a) && numeric(b) ? compare(a, b) === 0 : a === b;
        if (a && typeof a === 'object' && !numeric(a) && a !== COMPILED_NULL || b && typeof b === 'object' && !numeric(b) && b !== COMPILED_NULL) return invoke('binary', i, [a,b]);
        return op === '=' ? eq : !eq;
      }
      if (['<', '>', '<=', '>='].includes(op)) {
        if (!numeric(a) || !numeric(b)) return invoke('binary', i, [a,b]);
        const c = compare(a, b); return op === '<' ? c < 0 : op === '>' ? c > 0 : op === '<=' ? c <= 0 : c >= 0;
      }
      return runtime.arith(op, a, b, i);
    },
    // + - * / % past the safe integers: strings and decimals here, the rest by the analyzer.
    arith(op, a, b, i) {
      if (op === '+' && typeof a === 'string' && typeof b === 'string') return a + b;
      if (!numeric(a) || !numeric(b)) return invoke('binary', i, [a,b]);
      if (typeof a === 'number' && typeof b === 'number') {
        const r = op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : op === '%' && b !== 0 ? a % b
          : op === '/' && b !== 0 && a % b === 0 ? a / b : NaN;
        if (Number.isSafeInteger(r)) return r === 0 ? 0 : r;
      }
      const r = decOp(op, compiledOperand(a), compiledOperand(b), true);
      // Деление на 0: the analyzer raises it with its place (a Попытка catches it).
      if (!r) return invoke('binary', i, [a, b]);
      return compiledNumber(r);
    },
    unary(op, v, i) {
      if (op === 'not') return !runtime.truth(v);
      if (!numeric(v)) return invoke('unary', i, [v]);
      if (op === '+') return v;
      if (op !== '-') throw new CompiledDeclined('unary operator');
      return typeof v === 'number' ? -v : compiledUnbox(decNeg(v));
    },
    index(v, key, i) {
      if (!isObject(v)) return invoke('index', i, [v,key]);
      requireOwned(v);
      if (v.k === 'array' && typeof key === 'number' && Number.isInteger(key) && key >= 0 && key < v.items.length) return adopt(v.items[key]);
      if (platform && v.k === 'struct' && v.isMap) { const r = direct().directMapGet(v, boxArg(key)); if (r !== undefined) return adopt(r); }
      return invoke('index', i, [v,key]);
    },
    global(i) { return invoke('global', i); },
    construct(i, args) {
      if (platform) { const made = direct().directConstruct(plan.sites[i], args.map(boxArg)); if (made !== undefined) return adopt(made); }
      return invoke('construct', i, args);
    },
    member(v, i) {
      if (!isObject(v)) return invoke('member', i, [v]);
      requireOwned(v);
      if (platform && v.k === 'struct') { const f = direct().fieldGet(v, plan.sites[i].lname); if (f !== undefined) return adopt(f); }
      return invoke('member', i, [v]);
    },
    setMember(v, i, value) {
      if (!isObject(v)) return invoke('setMember', i, [v,value]);
      requireOwned(v);
      if (platform && v.k === 'struct') { const node = plan.sites[i]; if (direct().fieldSet(v, node.name, node.lname, boxArg(value))) return undefined; }
      return invoke('setMember', i, [v,value]);
    },
    setIndex(v, key, value, i) {
      if (!isObject(v)) return invoke('setIndex', i, [v,key,value]);
      requireOwned(v);
      if (platform && (v.k === 'struct' || v.k === 'array') && direct().directIndexSet(v, boxArg(key), boxArg(value))) return undefined;
      return invoke('setIndex', i, [v,key,value]);
    },
    // What Для Каждого walks: an array itself (its items read live, added ones are
    // visited too), else the bridge's snapshot (entries of a structure, rows...).
    iterate(v, i) {
      if (!isObject(v)) return invoke('iterate', i, [v]);
      requireOwned(v);
      const walked = v.k === 'array' ? (v.conds.some(Boolean) ? null : v) : invoke('iterate', i, [v]);
      if (!walked || walked.k !== 'array') throw new CompiledDeclined('iteration unknown');
      if (!options.full && walked.items.length > COMPILED_LOOP_LIMIT) throw new CompiledDeclined('iteration limit');
      return walked;
    },
    item(items, n) { if (n >= COMPILED_LOOP_LIMIT && !options.full) throw new CompiledDeclined('loop limit'); return adopt(items[n]); },
    method(v, i, args, refs) {
      const node = plan.sites[i], name = node.callee.lname;
      if (!isObject(v)) return invoke('method', i, [v, ...args], [null, ...refs]);
      requireOwned(v);
      if ((name === 'прочитать' || name === 'read') && !(v.k === 'rec' && /^(чтениеjson|jsonreader)$/i.test(v.type))) throw new CompiledDeclined('file read prohibited');
      if (name === 'выбратьстроку' || name === 'chooseitem') throw new CompiledDeclined('interactive method');
      if (platform && (v.k === 'array' || v.k === 'struct') && !refs.some(Boolean)) {
        const out = direct().directMethod(v, name, args.map(boxArg), !!node.statement, node, node.compiledContext.method.module.name);
        if (out !== undefined) return adopt(out);
      }
      if (platform && v.k === 'rec' && !refs.some(Boolean)) {
        const out = direct().directRecMethod(v, name, args.map(boxArg), !!node.statement);
        if (out !== undefined) return adopt(out);
      }
      return invoke('method', i, [v, ...args], [null, ...refs]);
    },
    // ВызватьИсключение: its description as the analyzer gives it (the bridge's
    // raise statement), thrown to the Попытка of the compiled code.
    raise(i, args, at, refs) {
      if (!platform) throw new CompiledDeclined('exception bridge unavailable');
      const status = platform('raise', plan.sites[i], args.map(boxArg));
      if (!status || !status.raised) throw new CompiledDeclined('raise');
      throw new CompiledRaise(status.error || '', status.errorText, at, refs, status.errorInfo);
    },
    raisedIn(e, at) { return e instanceof CompiledRaise && e.at === at && e.refs; },
    // A Попытка's state in the analyzer: its try depth while the body runs, the
    // error of ОписаниеОшибки/ИнформацияОбОшибке while Исключение does (execTry).
    tryEnter() {
      if (!platform) throw new CompiledDeclined('exception bridge unavailable');
      const rt = direct();
      rt.tryDepth = (rt.tryDepth || 0) + 1;
      return { error: [rt.lastError, rt.lastErrorText, rt.lastErrorUnknown, rt.lastErrorInfo] };
    },
    tryLeave() { direct().tryDepth--; },
    // An exception the analyzer passes on from a method that ended by it is its
    // description only (invokeBody); one of this call or of Исключение keeps its text.
    caught(e, at) {
      if (e instanceof CompiledRaise) return e.at === at || !e.refs ? e : { error: e.error, errorText: undefined, errorInfo: e.errorInfo };
      if (e && e.constructor && e.constructor.name === 'BslException') return { error: e.message, errorText: undefined, errorInfo: e.errorInfo };
      throw e;
    },
    exceptEnter(scope, e) {
      const rt = direct();
      rt.lastError = e.error;
      rt.lastErrorText = e.errorText ?? e.error.replace(/^\{[^}]*\}: /, '');
      rt.lastErrorUnknown = false;
      rt.lastErrorInfo = e.errorInfo;
    },
    exceptLeave(scope) { const rt = direct(); [rt.lastError, rt.lastErrorText, rt.lastErrorUnknown, rt.lastErrorInfo] = scope.error; },
    // A string function of one string (СтрДлина, ВРег...): no argument array; another value goes builtin.
    su(i, x) { return typeof x === 'string' ? plan.builtins[i].unary(x) : runtime.builtin(i, [x]); },
    builtin(i, args, refs = COMPILED_NO_REFS) {
      const b = plan.builtins[i];
      if (b.stringCall) {
        const value = b.stringCall(args);
        if (value !== BSL_STRING_MISS) return value && typeof value === 'object' ? adopt(value) : value;
      }
      if (platform && COMPILED_DIRECT_BUILTINS.has(b.name) && !refs.some(Boolean)) {
        const value = direct().directBuiltin(b.name, args.map(boxArg));
        if (value !== undefined) return adopt(value);
      }
      runtime.bind(args, refs);
      // The bridge takes the values themselves: no literal nodes made only to be read back.
      if (platform) return adopt(platform('builtin', b.node, args.map(boxArg), refs.map(r=>r?{set:v=>r.set(adopt(v))}:null), b.name));
      return adopt(callBuiltin(b.name, { ...b.node, args: args.map(v => v === runtime.omitted ? null : ({ t: 'lit', v: box(v) })) }, refs.map(r=>r?{set:v=>r.set(adopt(v))}:null)));
    },
  };
  runtime.K = plan.constants.map(adopt);
  return runtime;
}

// Diagnostic refusal reasons are data; the original evaluator remains the
// authority for errors/unknown values. Compilation caches code, never results.
export function evaluateCompiled(module, method, args, options, callBuiltin, platform = null, resolveModule = null) {
  // Workers create fresh ConfigIndex/MergedModule wrappers per request, but
  // retain parsed modules in the validated source cache. Extension/context
  // eligibility must be checked even when that parsed module already has code.
  if (module.kind !== 'common' || !module.base || module.exts.length) return { used: false, reason: 'module context or extensions', reused: false };
  let cache = COMPILED_CACHE.get(module.base);
  if (!cache) { cache = new WeakMap(); COMPILED_CACHE.set(module.base, cache); }
  let variants = cache.get(method);
  if (!variants) { variants = new Map(); cache.set(method,variants); }
  const inputTypes=args.map(a=>compiledInputType(a.value)),signature=inputTypes.join('|');
  let cached = variants.get(signature), reused = !!cached;
  if (cached && [...cached.dependencies].some(([name, base]) => {
    const dependency = resolveModule && resolveModule(name);
    return (dependency && dependency.base) !== base || dependency && dependency.exts.length;
  })) { cached = null; reused = false; }
  if (!cached) {
    const dependencies = new Map();
    try { cached = { plan: compiledPlan(module, method, resolveModule, dependencies, inputTypes), dependencies }; }
    catch (e) { cached = { reason: e instanceof CompiledDeclined ? e.message : 'code generation unavailable', dependencies }; }
    variants.set(signature, cached);
  }
  if (!cached.plan) return { used: false, reason: cached.reason, reused };
  try {
    // Container arguments may be evaluated only on a private shared clone.
    // Preserve aliasing/cycles between arguments; reject data, forms, queries,
    // unknown paths and resources before calling any compiled function.
    const cloned = new Map();
    const inputs = args.map(a => {
      if (a.ref || a.value && a.value.omitted) throw new CompiledDeclined('reference or omitted input');
      if (!a.value) throw new CompiledDeclined('unknown input');
      return compiledUnbox(compiledCloneInput(a.value,cloned));
    });
    const runtime = compiledRuntime(cached.plan, options, callBuiltin, platform);
    inputs.forEach(runtime.input);
    const value = compiledBox(cached.plan.invoke(runtime, inputs));
    return { used: true, value, reused, methods: cached.plan.methods, ir: cached.plan.ir, hybridBlocks: 0 };
  } catch (e) {
    return { used: false, reason: e instanceof CompiledDeclined ? e.message : e instanceof CompiledRaise || e && e.constructor && e.constructor.name === 'BslException' ? 'uncaught exception' : 'runtime guard', reused };
  }
}
