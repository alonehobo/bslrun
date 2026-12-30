// Code that asks the configuration whether an object exists before it names it — the BSP way of code
// shared by configurations that have a subsystem and those that do not:
//   Если ОбщегоНазначения.ПодсистемаСуществует("СтандартныеПодсистемы.Склад") Тогда …
//   Если ОбщегоНазначения.ЕстьРеквизитОбъекта("Импортер", Метаданные.Справочники.Номенклатура) Тогда …
//   Если Метаданные.Справочники.Найти("Склады") <> Неопределено Тогда …
//   Если Не ОбщегоНазначения.ПодсистемаСуществует(…) Тогда Возврат; КонецЕсли;
// The answer is the dump's: a branch the configuration never takes is dead (its names are not checked),
// one it takes is checked as any code; a question of a name the code computes has no answer, and the
// names of its branch are not reported either.
//
// guardRegions(body, ask) -> { dead: [[s, en]], unsure: [[s, en]] } — offsets of the module's text.
// ask: { subsystem(path), attribute(name, dir, object), object(dir, name), fullName(text) } -> true | false | null.
// guardAsk(index) -> the ask of a configuration index.

import { COLLECTIONS, FORM_KINDS } from './config-index.mjs';

const guardLit = (e) => (e && e.t === 'lit' && e.v && e.v.k === 'str' ? String(e.v.v) : null);
const guardUnwrap = (e) => { while (e && e.t === 'paren') e = e.e; return e; };
const guardIsUndefined = (e) => { e = guardUnwrap(e); return !!e && ((e.t === 'lit' && e.v && e.v.k === 'undef') || (e.t === 'id' && /^(неопределено|undefined)$/.test(e.lname))); };
const guardCallName = (e) => (e.callee.t === 'member' || e.callee.t === 'id' ? e.callee.lname : '');

// Метаданные.<Коллекция>.<Имя> (or .Найти("Имя") of it): { dir, name } of the dump, or null.
function guardMdObject(e) {
  e = guardUnwrap(e);
  if (!e || e.t !== 'member' || !e.obj || e.obj.t !== 'member' || !e.obj.obj || e.obj.obj.t !== 'id' || !/^(метаданные|metadata)$/.test(e.obj.obj.lname)) return null;
  const dir = COLLECTIONS[e.obj.lname];
  return dir ? { dir, name: e.name } : null;
}

// The value of a condition for the configuration: 'T', 'F'; 'X' — of something else (data, flags);
// 'U' — a question about the configuration that has no answer (a computed name).
function guardValue(e, ask, vars) {
  e = guardUnwrap(e);
  if (!e) return 'X';
  if (e.t === 'un' && e.op === 'not') { const v = guardValue(e.e, ask, vars); return v === 'T' ? 'F' : v === 'F' ? 'T' : v; }
  if (e.t === 'bin' && (e.op === 'and' || e.op === 'or')) {
    const a = guardValue(e.l, ask, vars), b = guardValue(e.r, ask, vars);
    const [win, lose] = e.op === 'and' ? ['F', 'T'] : ['T', 'F'];
    if (a === win || b === win) return win;
    if (a === 'U' || b === 'U') return 'U';
    if (a === 'X' || b === 'X') return 'X';
    return lose;
  }
  if (e.t === 'bin' && (e.op === '=' || e.op === '<>')) {
    const [x, y] = guardIsUndefined(e.r) ? [e.l, e.r] : guardIsUndefined(e.l) ? [e.r, e.l] : [null, null];
    if (!x || !y) return 'X';
    const v = guardValue(x, ask, vars, true);
    if (v !== 'T' && v !== 'F') return v;
    // Найти(…) <> Неопределено: found.
    return (v === 'T') === (e.op === '<>') ? 'T' : 'F';
  }
  if (e.t === 'id' && vars.has(e.lname)) return vars.get(e.lname);
  if (e.t !== 'call') return 'X';
  const l = guardCallName(e);
  const answer = (r) => (r === true ? 'T' : r === false ? 'F' : 'U');
  if (/^(подсистемасуществует|subsystemexists)$/.test(l)) {
    const path = guardLit(e.args[0]);
    return path == null ? 'U' : answer(ask.subsystem(path));
  }
  if (/^(естьреквизитобъекта|objectattributeexists)$/.test(l)) {
    const name = guardLit(e.args[0]);
    const md = guardMdObject(e.args[1]);
    return name == null || !md ? 'U' : answer(ask.attribute(name, md.dir, md.name));
  }
  if (/^(найти|find)$/.test(l) && e.callee.t === 'member') {
    const coll = guardUnwrap(e.callee.obj);
    if (coll && coll.t === 'member' && coll.obj && coll.obj.t === 'id' && /^(метаданные|metadata)$/.test(coll.obj.lname) && COLLECTIONS[coll.lname]) {
      const name = guardLit(e.args[0]);
      return name == null ? 'U' : answer(ask.object(COLLECTIONS[coll.lname], name));
    }
    return 'X';
  }
  if (/^(найтипополномуимени|findbyfullname)$/.test(l) && e.callee.t === 'member' && e.callee.obj.t === 'id' && /^(метаданные|metadata)$/.test(e.callee.obj.lname)) {
    const text = guardLit(e.args[0]);
    return text == null ? 'U' : answer(ask.fullName(text));
  }
  return 'X';
}

const guardExits = (body) => { const last = (body || []).filter(Boolean).at(-1); return !!last && (last.t === 'return' || last.t === 'raise'); };
const guardSpan = (list) => { const xs = (list || []).filter((s) => s && s.s != null); return xs.length ? [xs[0].s, xs.at(-1).en] : null; };

export function guardRegions(body, ask) {
  const dead = [], unsure = [];
  const vars = new Map(); // a variable assigned a question once: Есть = Метаданные.….Найти(…) <> Неопределено
  const add = (list, sp) => { if (sp) list.push(sp); };
  const block = (list) => {
    list = list || [];
    for (let i = 0; i < list.length; i++) {
      const st = list[i];
      if (!st) continue;
      if (st.t === 'assign' && st.target.t === 'id') {
        const v = guardValue(st.value, ask, vars);
        if (v !== 'X') vars.set(st.target.lname, v); else vars.delete(st.target.lname);
        continue;
      }
      if (st.t === 'if') {
        // Each branch is taken when the conditions before it are false and its own true.
        let reach = 'T';
        for (const b of st.branches) {
          const v = guardValue(b.cond, ask, vars);
          const here = reach === 'F' || v === 'F' ? 'F' : reach === 'U' || v === 'U' ? 'U' : 'T';
          if (here === 'F') add(dead, guardSpan(b.body)); else if (here === 'U') add(unsure, guardSpan(b.body)); else block(b.body);
          reach = reach === 'F' || v === 'T' ? 'F' : reach === 'U' || v === 'U' ? 'U' : 'T';
        }
        if (reach === 'F') add(dead, guardSpan(st.elseBody)); else if (reach === 'U') add(unsure, guardSpan(st.elseBody)); else block(st.elseBody);
        // Если Не ПодсистемаСуществует(…) Тогда Возврат; КонецЕсли — the rest runs only when it exists.
        if (st.branches.length === 1 && !(st.elseBody && st.elseBody.length) && guardExits(st.branches[0].body)) {
          const v = guardValue(st.branches[0].cond, ask, vars);
          const rest = guardSpan(list.slice(i + 1));
          if (v === 'T') { add(dead, rest); return; }
          if (v === 'U') { add(unsure, rest); return; }
        }
        continue;
      }
      if (st.t === 'while' || st.t === 'for' || st.t === 'foreach') { block(st.body); continue; }
      if (st.t === 'try') { block(st.body); block(st.except); }
    }
  };
  block(body);
  return { dead, unsure };
}

export const inRegion = (regions, s) => s != null && regions.some(([a, b]) => s >= a && s <= b);

// The answers of a configuration (with its extensions) to the questions code asks about it.
export function guardAsk(index) {
  const owners = ['', ...(index.source.extensions || [])];
  const read = (rel) => owners.map((o) => index.source.read(o, rel)).filter(Boolean);
  const cache = new Map(); // rel|tag -> the names of the children (Configuration.xml is large)
  const children = (texts, tag, rel) => {
    const key = rel + '|' + tag;
    if (cache.has(key)) return cache.get(key);
    const out = new Set();
    cache.set(key, out);
    for (const t of texts) {
      const at = t.indexOf('<ChildObjects>');
      if (at < 0) continue;
      for (const m of t.slice(at).matchAll(new RegExp('<' + tag + '>([^<]+)</' + tag + '>', 'g'))) out.add(m[1].trim().toLowerCase());
    }
    return out;
  };
  const object = (dir, name) => {
    if (!dir) return null;
    const tag = { Catalogs: 'Catalog', Documents: 'Document', Enums: 'Enum', InformationRegisters: 'InformationRegister', AccumulationRegisters: 'AccumulationRegister',
      AccountingRegisters: 'AccountingRegister', CalculationRegisters: 'CalculationRegister', DataProcessors: 'DataProcessor', Reports: 'Report',
      ChartsOfCharacteristicTypes: 'ChartOfCharacteristicTypes', ChartsOfAccounts: 'ChartOfAccounts', ChartsOfCalculationTypes: 'ChartOfCalculationTypes',
      BusinessProcesses: 'BusinessProcess', Tasks: 'Task', ExchangePlans: 'ExchangePlan', Constants: 'Constant', DocumentJournals: 'DocumentJournal',
      CommonModules: 'CommonModule', CommonForms: 'CommonForm', CommonCommands: 'CommonCommand', CommonAttributes: 'CommonAttribute',
      SessionParameters: 'SessionParameter', DefinedTypes: 'DefinedType', FunctionalOptions: 'FunctionalOption', Roles: 'Role', Subsystems: 'Subsystem' }[dir];
    if (!tag) return null;
    const conf = read('Configuration.xml');
    return conf.length ? children(conf, tag, 'Configuration.xml').has(String(name).toLowerCase()) : null;
  };
  return {
    subsystem(path) {
      const parts = String(path).split('.').map((x) => x.trim()).filter(Boolean);
      if (!parts.length) return null;
      let from = 'Configuration.xml';
      if (!read(from).length) return null;
      let rel = 'Subsystems';
      for (const p of parts) {
        if (!children(read(from), 'Subsystem', from).has(p.toLowerCase())) return false;
        from = rel + '/' + p + '.xml';
        rel += '/' + p + '/Subsystems';
      }
      return true;
    },
    object,
    attribute(name, dir, objectName) {
      if (object(dir, objectName) !== true) return object(dir, objectName) === false ? false : null;
      const meta = index.objectMeta(dir, objectName);
      if (!meta) return null;
      const l = String(name).toLowerCase();
      // A register's dimensions and resources are not in its attributes here: no answer for a register.
      if (/Registers$/.test(dir) && !(meta.attributes || []).some((a) => a.name.toLowerCase() === l)) return null;
      return (meta.attributes || []).some((a) => a.name.toLowerCase() === l) || (meta.dimensions || []).some((a) => a.name.toLowerCase() === l)
        || (meta.resources || []).some((a) => a.name.toLowerCase() === l);
    },
    fullName(text) {
      const [kind, name, ...rest] = String(text).split('.');
      if (!name || rest.length) return null;
      const dir = FORM_KINDS[kind.toLowerCase()] || (kind.toLowerCase() === 'подсистема' || kind.toLowerCase() === 'subsystem' ? 'Subsystems' : null);
      return object(dir, name);
    },
  };
}
