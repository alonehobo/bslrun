// Division by zero in a method: each А / Б and А % Б whose divisor the code does not keep from zero.
// Kept: a divisor that is a literal other than 0 (or a variable last assigned one), one tested before —
// in the condition of the branch (Если Б <> 0, Б > 0, ЗначениеЗаполнено(Б), the right of И), the
// other branch of ?(Б = 0, …, А / Б), or an early exit before it (Если Б = 0 Тогда Возврат …) — and
// Макс(Б, 1), ?(Б > 0, Б, 1). The test and the division name one expression (Строка.Количество keeps
// Строка.Количество). A field of a structure the module builds and keeps from zero wherever it writes it
// is kept on a value looked up (Данные = Соответствие.Получить(К); Данные.Выход): see keptFields.
// A literal 0 is an error for certain; an unkept divisor depends on the data.
//
// divisions(body, fields) -> [{ node (the division), divisor, zero (a literal 0), inTry (in a Попытка body) }].

const ZERO = (e) => e && e.t === 'lit' && e.v && e.v.k === 'num' && Number(e.v.v) === 0;
const NONZERO_LIT = (e) => e && e.t === 'lit' && e.v && e.v.k === 'num' && Number(e.v.v) !== 0;
const POSITIVE_LIT = (e) => NONZERO_LIT(e) && Number(e.v.v) > 0;
const unwrap = (e) => { while (e && e.t === 'paren') e = e.e; return e; };

// An expression as a key the tests and the divisions compare by: Строка.Количество, Т[0].Сумма.
export function exprKey(e) {
  e = unwrap(e);
  if (!e) return null;
  switch (e.t) {
    case 'id': return e.lname;
    case 'member': { const o = exprKey(e.obj); return o == null ? null : o + '.' + e.lname; }
    case 'index': { const o = exprKey(e.obj), i = exprKey(e.index); return o == null || i == null ? null : o + '[' + i + ']'; }
    case 'lit': return e.v ? '#' + e.v.k + ':' + e.v.v : null;
    case 'call': {
      const c = exprKey(e.callee);
      if (c == null) return null;
      const args = e.args.map((a) => (a ? exprKey(a) : ''));
      return args.some((a) => a == null) ? null : c + '(' + args.join(',') + ')';
    }
    case 'un': { const x = exprKey(e.e); return x == null ? null : e.op + x; }
    default: return null;
  }
}

// The expressions not zero when a condition holds (T) and when it does not (F).
function whenTrue(c, out = new Set()) {
  c = unwrap(c);
  if (!c) return out;
  if (c.t === 'bin') {
    const op = String(c.op).toLowerCase();
    if (op === 'and' || op === 'и') { whenTrue(c.l, out); whenTrue(c.r, out); return out; }
    const l = unwrap(c.l), r = unwrap(c.r);
    if (op === '<>') { if (ZERO(r)) add(out, l); else if (ZERO(l)) add(out, r); }
    if (op === '>') { if (ZERO(r) || POSITIVE_LIT(r)) add(out, l); }
    if (op === '<') { if (ZERO(l) || POSITIVE_LIT(l)) add(out, r); }
    if (op === '>=') { if (POSITIVE_LIT(r)) add(out, l); }
    if (op === '<=') { if (POSITIVE_LIT(l)) add(out, r); }
    if (op === '=') { if (NONZERO_LIT(r)) add(out, l); else if (NONZERO_LIT(l)) add(out, r); }
    return out;
  }
  if (c.t === 'un' && /^(not|не)$/i.test(c.op)) return whenFalse(c.e, out);
  if (c.t === 'call' && c.callee.t === 'id' && /^(значениезаполнено|valueisfilled)$/.test(c.callee.lname) && c.args[0]) add(out, c.args[0]);
  return out;
}
function whenFalse(c, out = new Set()) {
  c = unwrap(c);
  if (!c) return out;
  if (c.t === 'bin') {
    const op = String(c.op).toLowerCase();
    if (op === 'or' || op === 'или') { whenFalse(c.l, out); whenFalse(c.r, out); return out; }
    const l = unwrap(c.l), r = unwrap(c.r);
    if (op === '=') { if (ZERO(r)) add(out, l); else if (ZERO(l)) add(out, r); }
    if (op === '<=') { if (ZERO(r)) add(out, l); }
    if (op === '>=') { if (ZERO(l)) add(out, r); }
    return out;
  }
  if (c.t === 'un' && /^(not|не)$/i.test(c.op)) return whenTrue(c.e, out);
  return out;
}
function add(set, e) { const k = exprKey(e); if (k != null) set.add(k); }
const union = (a, b) => (b.size ? new Set([...a, ...b]) : a);

// A statement list leaves the block: its last statement returns, raises or jumps.
function exits(body) {
  const last = (body || []).filter(Boolean).slice(-1)[0];
  return !!last && /^(return|raise|break|continue)$/.test(last.t);
}

const STRUCTURE = /^(структура|structure|фиксированнаяструктура|fixedstructure)$/;
const LOOKUP = /^(получить|get)$/;
const ADD = /^(добавить|add)$/;
const FILL = /^(заполнитьзначениясвойств|fillpropertyvalues)$/;
const keysOf = (e) => { e = unwrap(e); return e && e.t === 'lit' && e.v && e.v.k === 'str' ? String(e.v.v).split(',').map((k) => k.trim().toLowerCase()).filter(Boolean) : null; };

// The statements of a body with the expressions not zero at each point. on.division(node, divisor, inTry)
// for each division whose divisor is not kept; on.write(field, kept, created) for each write of a field
// (Новый Структура("…, Ф", …) and Х.Вставить("Ф", …) create it, Х.Ф = … sets it); on.fillAll() for a
// ЗаполнитьЗначенияСвойств without a list of properties into anything but a new row of a collection. fields: the fields the module keeps (keptFields),
// roots: the variables whose value is looked up or built (lookupRoots).
function walk(body, fields, roots, on) {
  let tryDepth = 0;
  const rows = assignedOnly(body, (v) => v.t === 'call' && v.callee.t === 'member' && ADD.test(v.callee.lname));
  const isRow = (e) => { e = unwrap(e); return !!e && ((e.t === 'call' && e.callee.t === 'member' && ADD.test(e.callee.lname)) || (e.t === 'id' && rows.has(e.lname))); };
  const kept = (divisor, guards) => {
    const d = unwrap(divisor);
    if (!d) return true;
    if (NONZERO_LIT(d)) return true;
    if (d.t === 'un' && d.op === '-') return kept(d.e, guards);
    // Макс(Б, 1): never below a positive literal.
    if (d.t === 'call' && d.callee.t === 'id' && /^(макс|max)$/.test(d.callee.lname) && d.args.some((a) => POSITIVE_LIT(unwrap(a)))) return true;
    // ?(Б > 0, Б, 1): each branch kept on its side of the condition.
    if (d.t === 'tern') return kept(d.a, union(guards, whenTrue(d.c))) && kept(d.b, union(guards, whenFalse(d.c)));
    // Данные.Выход of Данные = Соответствие.Получить(…): a field every structure of the module keeps.
    if (d.t === 'member' && fields.has(d.lname) && unwrap(d.obj).t === 'id' && roots.has(unwrap(d.obj).lname)) return true;
    const k = exprKey(d);
    return k != null && guards.has(k);
  };
  const write = (name, value, guards, created) => on.write(name, value != null && kept(value, guards), created);
  const expr = (e, guards) => {
    if (!e || typeof e !== 'object') return;
    switch (e.t) {
      case 'bin': {
        const op = String(e.op).toLowerCase();
        if (op === 'and' || op === 'и') { expr(e.l, guards); expr(e.r, union(guards, whenTrue(e.l))); return; }
        if (op === 'or' || op === 'или') { expr(e.l, guards); expr(e.r, union(guards, whenFalse(e.l))); return; }
        expr(e.l, guards); expr(e.r, guards);
        if ((op === '/' || op === '%') && !kept(e.r, guards)) on.division(e, unwrap(e.r), tryDepth > 0);
        return;
      }
      case 'tern': expr(e.c, guards); expr(e.a, union(guards, whenTrue(e.c))); expr(e.b, union(guards, whenFalse(e.c))); return;
      case 'un': case 'paren': case 'await': expr(e.e, guards); return;
      case 'member': expr(e.obj, guards); return;
      case 'index': expr(e.obj, guards); expr(e.index, guards); return;
      case 'call': {
        expr(e.callee, guards); for (const a of e.args) if (a) expr(a, guards);
        const callee = e.callee;
        if (callee.t === 'member' && /^(вставить|insert)$/.test(callee.lname)) { const keys = keysOf(e.args[0]); if (keys && keys.length === 1) write(keys[0], e.args[1], guards, true); }
        // ЗаполнитьЗначенияСвойств into a new row of a collection (Т.Добавить(), Строка = Т.Добавить()) writes no structure.
        if (callee.t === 'id' && FILL.test(callee.lname) && !isRow(e.args[0])) {
          const keys = e.args[2] ? keysOf(e.args[2]) : null;
          if (keys && keys.length) for (const k of keys) on.write(k, false, false); else on.fillAll();
        }
        return;
      }
      case 'new': case 'newdyn':
        for (const a of e.args || []) if (a) expr(a, guards);
        if (e.t === 'new' && STRUCTURE.test(e.ltype || '') && e.args && e.args.length) {
          const keys = keysOf(e.args[0]);
          if (keys) keys.forEach((k, i) => write(k, e.args[i + 1], guards, true));
        }
        return;
      default:
    }
  };
  // A variable assigned: the tests of it and of its members no longer hold; a kept value keeps it.
  const forget = (guards, target) => {
    const k = exprKey(target);
    if (k == null) return guards;
    const next = new Set([...guards].filter((g) => g !== k && !g.startsWith(k + '.') && !g.startsWith(k + '[')));
    return next;
  };
  const block = (list, guards) => {
    for (const st of list || []) {
      if (!st) continue;
      switch (st.t) {
        case 'assign': {
          expr(st.value, guards);
          if (st.target.t !== 'id') expr(st.target, guards);
          if (st.target.t === 'member') write(st.target.lname, st.value, guards, false);
          const keeps = kept(st.value, guards);
          guards = forget(guards, st.target);
          if (keeps) guards = union(guards, new Set([exprKey(st.target)].filter((k) => k != null)));
          break;
        }
        case 'expr': case 'execute': expr(st.e, guards); break;
        case 'return': expr(st.value, guards); break;
        case 'raise': for (const a of st.args || []) expr(a, guards); break;
        case 'if': {
          let before = guards;
          for (const b of st.branches) {
            expr(b.cond, before);
            block(b.body, union(before, whenTrue(b.cond)));
            before = union(before, whenFalse(b.cond));
          }
          block(st.elseBody, before);
          // Если Б = 0 Тогда Возврат; КонецЕсли — after it Б is not 0.
          if (!(st.elseBody && st.elseBody.length) && st.branches.every((b) => exits(b.body))) guards = before;
          break;
        }
        case 'while': expr(st.cond, guards); block(st.body, union(guards, whenTrue(st.cond))); break;
        case 'for': expr(st.from, guards); expr(st.to, guards); block(st.body, forget(guards, { t: 'id', lname: st.lvar })); break;
        case 'foreach': expr(st.coll, guards); block(st.body, forget(guards, { t: 'id', lname: st.lvar })); break;
        case 'try': tryDepth++; block(st.body, guards); tryDepth--; block(st.except, guards); break;
        default:
      }
    }
  };
  block(body, new Set());
}

// The variables of a body every assignment of which is a value test(value) takes; a loop variable is none.
function assignedOnly(body, test) {
  const all = new Map();
  const mark = (name, ok) => all.set(name, (all.has(name) ? all.get(name) : true) && ok);
  const visit = (list) => {
    for (const st of list || []) {
      if (!st) continue;
      if (st.t === 'assign' && st.target.t === 'id') { const v = unwrap(st.value); mark(st.target.lname, !!v && test(v)); }
      if (st.t === 'for' || st.t === 'foreach') mark(st.lvar, false);
      for (const b of st.branches || []) visit(b.body);
      visit(st.elseBody); visit(st.body); visit(st.except);
    }
  };
  visit(body);
  return new Set([...all].filter(([, ok]) => ok).map(([name]) => name));
}

// The variables that look a value up (Соответствие.Получить(К), Т[К]) or build a structure: what the
// module put there, not a row of data (a Выборка, a loop variable).
const lookupRoots = (body) => assignedOnly(body, (v) => (v.t === 'call' && v.callee.t === 'member' && LOOKUP.test(v.callee.lname))
  || v.t === 'index' || (v.t === 'new' && STRUCTURE.test(v.ltype || '')));

// The fields of the structures a module builds that it keeps from zero: the module creates the field
// (Новый Структура, Вставить) and every write of it — those and Х.Ф = … — is kept where it is written.
// A ЗаполнитьЗначенияСвойств without a list of properties may write any: then none is kept.
export function keptFields(bodies) {
  const writes = new Map(), created = new Set();
  let any = false;
  const none = new Set();
  for (const body of bodies) walk(body, none, none, {
    division() {},
    write(name, kept, create) { writes.set(name, (writes.has(name) ? writes.get(name) : true) && kept); if (create) created.add(name); },
    fillAll() { any = true; },
  });
  if (any) return none;
  return new Set([...writes].filter(([name, kept]) => kept && created.has(name)).map(([name]) => name));
}

export function divisions(body, fields = new Set()) {
  const found = [];
  walk(body, fields, fields.size ? lookupRoots(body) : new Set(), {
    division(node, divisor, inTry) { found.push({ node, divisor, zero: ZERO(divisor), inTry }); },
    write() {},
    fillAll() {},
  });
  return found;
}
