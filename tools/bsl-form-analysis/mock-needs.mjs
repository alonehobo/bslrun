// What a run of the code lacks, told so that it can be read from a base (mock-fill.mjs, check_code run.fill):
// the sources of each query with the conditions its rows are chosen by, the objects of references met, constants,
// options, parameters of the session, identifiers of metadata. Collected as the query is about to run: by then the
// parameters and the temporary tables have their values, so a large table is asked by them and not whole.
// A condition left out (an expression, a field of a table that is not read yet) only makes the rows more; one kept
// never drops a row the query would take. Nothing is collected unless the analyzer has needs.
import { VT_KINDS, qAliasOf, qEachPath, qEdge, qEmptyRef, qIsNull, qValueKey, tableKey } from './query-run.mjs';
import { canonRef, refSpelling } from './mocks.mjs';

const NEED_TABLE = /^(Справочник|Документ|ПланВидовХарактеристик|ПланСчетов|ПланВидовРасчета|ПланОбмена|БизнесПроцесс|Задача|РегистрСведений|РегистрНакопления|РегистрБухгалтерии|РегистрРасчета|ЖурналДокументов|Последовательность|Catalog|Document|ChartOfCharacteristicTypes|ChartOfAccounts|ChartOfCalculationTypes|ExchangePlan|BusinessProcess|Task|InformationRegister|AccumulationRegister|AccountingRegister|CalculationRegister|DocumentJournal|Sequence)\.[\p{L}_][\p{L}\d_]*(\.[\p{L}_][\p{L}\d_]*)?$/iu;
const NEED_FIELD = /^[\p{L}_][\p{L}\d_]*$/u;
// Names a query has and a table does not, or which cannot be compared in a condition.
const NEED_NOT_FIELD = /^(моментвремени|pointintime|представление|presentation|версияданных|dataversion|\*)$/i;
const NEED_MANY = 20000;    // values of one condition kept
const NEED_VARIANTS = 16;   // readings of one table by one set of fields told apart
const NEED_FLIP = { '=': '=', '<': '>', '>': '<', '<=': '>=', '>=': '<=' };
const NEED_OPS = { '<': 'lt', '>': 'gt', '<=': 'le', '>=': 'ge' };

/** A value of the run as the reader of the base takes it: ['r', reference] | ['s', text] | ['n', digits] | ['b', …] |
 *  ['d', ГГГГММДДччммсс] | ['e', value of a platform's enumeration] | ['u']; null — not one of these. */
export function needValue(v) {
  if (!v) return null;
  if (v.k === 'mdenum' || (v.k === 'enum' && !v.mock)) {
    const text = refSpelling(v.text);
    if (/^(ВидДвиженияНакопления|ВидДвиженияБухгалтерии|ВидСчета)\.[\p{L}]+$/u.test(text)) return ['e', text];
    return /^[\p{L}]+\.[\p{L}_][\p{L}\d_]*\.[\p{L}\d_-]+(\(\))?$/u.test(text) ? ['r', text.replace(/\(\)$/, '')] : null;
  }
  if (v.k === 'num') return ['n', String(v.v)];
  if (v.k === 'str') return ['s', String(v.v)];
  if (v.k === 'bool') return ['b', v.v];
  if (v.k === 'date') return ['d', (String(v.v) + '00000000000000').slice(0, 14)];
  return v.k === 'undef' ? ['u'] : null;
}
// Identifiers made by the code itself (a new object, a new key): a base has nothing by them.
const needOwnIds = new Set();
export function needOwnId(id) { if (needOwnIds.size > 200000) needOwnIds.clear(); needOwnIds.add(id); return id; }
const needIsOwn = (ref) => needOwnIds.has(String(ref).split('.')[2]?.toLowerCase());
const needKey = (x) => (x[0] === 'r' ? 'r' + canonRef(x[1]) : x[0] + (x.length > 1 ? String(x[1]) : ''));

/** What the run asked for; list() gives it as the host sends it to the base. */
export class MockNeeds {
  constructor() { needOwnIds.clear(); this.groups = new Map(); this.objects = new Map(); this.names = new Map(); }

  object(text) {
    const ref = refSpelling(String(text)).replace(/\(\)$/, ''), p = ref.split('.');
    if (p.length !== 3 || p[0] === 'Перечисления' || /^(ПустаяСсылка|EmptyRef)$/i.test(p[2]) || needIsOwn(ref) || !needValue({ k: 'mdenum', text: ref })) return;
    this.objects.set(canonRef(ref), ref);
  }
  name(kind, name) { if (name) this.names.set(kind + ':' + String(name).toLowerCase(), { kind, name: String(name) }); }

  // more.wait: a condition of the query waits for what is asked now, without it the rows are too many (fillStep asks them last).
  // conds: [{ f: 'Поле[.Реквизит]', op: in | hier | lt | gt | le | ge | pre, v: [value] }], all of them hold.
  // more.fields: the fields the query names (lower case); of many rows the base gives only them, without it — all.
  // op has: there is a row of another table — v: [['t', 'Документ.Заказ'], ['p', 'Поле=ПолеТойТаблицы'], …].
  rows(table, conds = [], more = {}) {
    if (!NEED_TABLE.test(table)) return;
    const list = conds.filter((c) => c.v.length <= NEED_MANY).map((c) => {
      const keyed = new Map((c.op === 'in' ? c.v.filter((x) => x[0] !== 'r' || !needIsOwn(x[1])) : c.v).map((x) => [needKey(x), x]));
      return { f: c.f, op: c.op, v: [...keyed.values()], key: [...keyed.keys()].sort().join('\u0001') };
    }).sort((a, b) => (a.f + a.op < b.f + b.op ? -1 : 1));
    // No value can match: no row is asked for.
    if (list.some((c) => !c.v.length)) return;
    const shape = [tableKey(table), more.kind || 'rows', more.wait ? 'wait' : '', more.take || '', JSON.stringify(more.at || null), more.top ? JSON.stringify([more.top, more.order, list.map((c) => c.key)]) : '', ...list.map((c) => c.f.toLowerCase() + ' ' + c.op + (c.op === 'in' ? '' : ' ' + c.key))].join('\u0002');
    const { fields = null, ...own } = more;
    let g = this.groups.get(shape);
    if (!g) this.groups.set(shape, g = { table, more: own, sets: new Map(), fields: fields && new Set(fields) });
    else if (!fields) g.fields = null;
    else if (g.fields) for (const f of fields) g.fields.add(f);
    g.sets.set(list.map((c) => c.key).join('\u0002'), list);
    // A query in a loop: its many values are read at once (more rows than each alone asks, none less).
    if (g.sets.size > NEED_VARIANTS * 8) g.sets = new Map(needUnion([...g.sets.values()]).map((s) => [s.map((c) => c.key).join('\u0002'), s]));
  }

  list() {
    const out = [];
    for (const g of this.groups.values())
      for (const conds of needUnion([...g.sets.values()])) out.push({ kind: 'rows', table: g.table, ...g.more, ...(g.fields ? { fields: [...g.fields].sort() } : {}), conds: conds.map(({ f, op, v }) => ({ f, op, v })) });
    for (const ref of this.objects.values()) out.push({ kind: 'object', ref });
    return [...out, ...this.names.values()];
  }
}

// Sets of conditions over the same fields made fewer: those that differ in one field's values have them together;
// still many — the values of every field together.
function needUnion(sets) {
  if (sets.length < 2) return sets;
  const join = (list, at) => list[0].map((c, i) => {
    if (c.op !== 'in' || !at(i)) return c;
    const all = new Map();
    for (const s of list) for (const x of s[i].v) all.set(needKey(x), x);
    return { ...c, v: [...all.values()], key: [...all.keys()].sort().join('\u0001') };
  });
  let best = sets;
  sets[0].forEach((c, i) => {
    if (c.op !== 'in') return;
    const by = new Map();
    for (const s of sets) { const k = s.map((x, j) => (j === i ? '' : x.key)).join('\u0002'); if (!by.has(k)) by.set(k, []); by.get(k).push(s); }
    if (by.size < best.length) best = [...by.values()].map((list) => join(list, (j) => j === i));
  });
  return best.length <= NEED_VARIANTS ? best : [join(sets, () => true)];
}

const needAnd = (e, out = []) => { if (e && e.type === 'BinaryOp' && e.operator === 'AND') { needAnd(e.left, out); needAnd(e.right, out); } else if (e) out.push(e); return out; };
const needTry = (fn) => { try { return fn(); } catch { return null; } };

/** The sources of one ВЫБРАТЬ and the attributes it takes by references, told to run.env.needs. Gives the tables of the
 *  nested queries computed on the way: the query itself takes them ready. */
export function needsOfSelect(run, q) {
  const needs = run.env.needs, ready = new Map(), list = [], lost = new Set(), firm = needFirm(q.where);
  const walk = (clause, own) => {
    if (clause.source.type === 'JoinedTable') for (const c of clause.source.clauses) walk(c, own);
    else {
      const s = { src: clause.source, alias: qAliasOf(clause), on: [], rows: [], columns: [] };
      list.push(s); own.push(s);
    }
    for (const j of clause.joins || []) {
      const left = [...own], right = [];
      walk({ source: j.source, alias: j.alias }, right);
      // ПО of an outer join says nothing of the side whose rows stay without a pair.
      // One of those a condition of ГДЕ turns down is an inner join.
      const sides = [!/^(Right|Full)$/.test(j.joinType || '') || left.some((s) => firm.has(s.alias)), !/^(Left|Full)$/.test(j.joinType || '') || right.some((s) => firm.has(s.alias))];
      if (sides[0]) for (const s of right) s.on.push(j.on);
      if (sides[1]) for (const s of left) s.on.push(j.on);
      own.push(...right);
    }
  };
  for (const clause of q.from || []) walk(clause, []);

  const known = [];
  const physical = [];
  for (const s of list) {
    if (s.src.type === 'Table' && NEED_TABLE.test(s.src.name)) { physical.push(s); continue; }
    const t = needTry(() => {
      if (s.src.type === 'Subquery') { ready.set(s.src, null); const made = run.select(s.src.query); ready.set(s.src, made); return made; }
      return s.src.type === 'Table' ? (/\./.test(s.src.name) ? run.env.table(tableKey(s.src.name)) : run.tableOf(s.src.name)) : null;
    });
    if (t) { s.rows = t.rows; s.columns = t.columns; s.name = s.alias; known.push(s); } else lost.add(s.alias);
  }
  const only = list.length === 1;
  // The source chosen best by what is known goes first: «А СОЕДИНЕНИЕ Б ПО А.Б = Б.Ссылка ГДЕ Б.Объект = &Объект» reads Б, then А by it.
  const left = [...physical];
  for (const s of physical) Object.assign(s, { left, lost, all: list });
  while (left.length) {
    const told = left.map((s) => needSource(run, q, s, known, only)), rank = told.map((t) => t.rank);
    const next = rank.indexOf(Math.max(...rank)), s = left.splice(next, 1)[0];
    needAsk(run, s, told[next], needs);
    known.push(s);
  }
  needPaths(run, q, known, only, needs);
  return ready;
}

// What is known of the rows of a source: its table, the conditions, rank — whose turn it is: one chosen by values and by no source
// left, one whose values are not read yet, one chosen by values but joined to a source left, the others. wait — a condition by
// values not read yet; blind — by a temporary table that is not made: the query does not run now, its rows are asked when it does.
function needSource(run, q, s, known, only) {
    const parts = s.src.name.split('.'), register = /^(регистр|informationr|accumulationr|accountingr|calculationr)/i.test(parts[0]);
    const kind = register && parts.length === 3 ? VT_KINDS[parts[2].toLowerCase()] : null, table = register ? parts.slice(0, 2).join('.') : s.src.name;
    s.name = table;
    s.wait = s.leans = s.blind = false;
    const meta = needTry(() => run.env.meta && run.env.meta(table));
    // A virtual table not computed from the records (ДвиженияССубконто, Остатки of an accounting register).
    if (register && parts.length === 3 && (!kind || /^(регистрб|accounting)/i.test(parts[0]))) return { rank: 3, skip: true };
    const dims = kind && new Set((meta || []).filter((f) => f.dimension).map((f) => f.name.toLowerCase()));
    const conds = [];
    const take = (e, head) => { for (const one of needAnd(e)) for (const c of needCond(run, one, s, known, head, only) || []) if (!kind || dims.has(c.f.split('.')[0].toLowerCase())) { if (!kind || c.op !== 'has') conds.push(c); } };
    const params = s.src.params || [], at = (n) => (params[n] && !(params[n].type === 'Literal' && params[n].valueType === 'null') ? params[n] : null);
    if (kind && at(kind.condition)) take(at(kind.condition), true);
    if (q.where) take(q.where, false);
    for (const on of s.on) take(on, false);
    const strong = conds.some((c) => c.op === 'in' && (!c.v.length || c.v.some((x) => /^[rs]$/.test(x[0]) && (c.f === 'Ссылка' || !/\.(ПустаяСсылка|EmptyRef)$/i.test(x[1])))));
    if (s.blind && !strong) return { rank: 1, skip: true };
    const first = !kind && only && !s.wait && !s.on.length ? needFirst(q, s, parts, (e) => needCond(run, e, s, known, false, true)) : null;
    return { table, kind, conds, at, rank: s.leans ? (strong ? 2 : 0) : strong ? 4 : s.wait ? 3 : 1, more: { ...(first || (s.wait ? { wait: true } : {})), ...(!kind || kind.slice ? needFields(q, meta) : {}) } };
}
function needAsk(run, s, { table, kind, conds, at, more, skip }, needs) {
    if (skip) return;
    if (!kind) needs.rows(table, conds, more);
    else {
      const edge = (n) => { const e = at(n); return e ? needTry(() => qEdge(run.eval(e, { env: new Map(), sources: [] }))) : null; };
      const bound = (v) => (v ? { date: v.v, ...(v.moment ? { ref: refSpelling(v.moment.text) } : {}), ...(v.open ? { open: true } : {}), ...(v.shut ? { shut: true } : {}) } : null);
      if (kind.slice) needs.rows(table, conds, { ...more, kind: 'slice', take: kind.slice > 0 ? 'last' : 'first', at: bound(edge(0)) });
      else if (kind.balance) needs.rows(table, conds, { ...more, kind: 'balance', at: bound(edge(kind.onlyBalance ? 0 : 1)) });
      else {
        const [from, to] = [edge(0), edge(1)];
        needs.rows(table, [...conds, ...(from ? [{ f: 'Период', op: 'ge', v: [['d', from.v]] }] : []), ...(to ? [{ f: 'Период', op: 'le', v: [['d', to.v]] }] : [])], more);
      }
    }
    // The rows there are already, by the conditions: the sources joined after it are asked by their values.
    const t = needTry(() => run.env.table(tableKey(table)));
    if (t) { s.rows = t.rows.filter((r) => needHolds(r, conds)); s.columns = t.columns; }
}

// Whether a row meets the conditions on its own fields; a field it does not have is not known to refuse it.
export function needHolds(row, conds) {
  return conds.every((c) => {
    if (c.f.includes('.') || (c.op !== 'in' && !NEED_COMPARE[c.op])) return true;
    const x = needValue(row.get(c.f.toLowerCase()));
    if (!x) return true;
    if (c.op !== 'in') return x[0] !== c.v[0][0] || (x[0] !== 'd' && x[0] !== 'n') || NEED_COMPARE[c.op](x[0] === 'n' ? Number(x[1]) - Number(c.v[0][1]) : x[1] < c.v[0][1] ? -1 : x[1] > c.v[0][1] ? 1 : 0);
    let set = NEED_SETS.get(c);
    if (!set) NEED_SETS.set(c, set = new Set(c.v.map(needLoose)));
    return set.has(needLoose(x));
  });
}
const NEED_SETS = new WeakMap();
const needLoose = (x) => (x[0] === 's' ? 's' + x[1].trimEnd().toLowerCase() : needKey(x));
const NEED_COMPARE = { lt: (n) => n < 0, gt: (n) => n > 0, le: (n) => n <= 0, ge: (n) => n >= 0 };

// One condition of И as conditions on the fields of the source; null: it says nothing of them.
// bare: the condition of a virtual table, its fields stand without the alias.
function needCond(run, e, s, known, bare, only) {
  const own = (x) => {
    const p = !x ? null : x.type === 'Identifier' ? [x.name] : x.type === 'CompoundIdentifier' ? x.parts : null;
    if (!p) return null;
    const rest = bare ? p : p.length > 1 && p[0].toLowerCase() === s.alias ? p.slice(1) : needLonely(run, s, p[0].toLowerCase(), only) ? p : null;
    return rest && rest.every((n) => NEED_FIELD.test(n)) && !rest.some((n) => NEED_NOT_FIELD.test(n)) && !/^(истина|ложь|true|false|null|неопределено|undefined)$/i.test(rest[0]) ? rest.join('.') : null;
  };
  // The values an expression may have: one of the parameters alone, or those of a field of a source known.
  const values = (x) => {
    const heads = needHeads(x), head = heads.size === 1 ? known.find((k) => heads.has(k.alias)) : null;
    if (!head && !heads.has(s.alias)) { if (s.left.some((k) => k !== s && heads.has(k.alias))) s.leans = true; if ([...heads].some((h) => s.lost.has(h))) s.blind = true; }
    if (head && head.wait) { s.wait = true; return null; }
    if (!head) return own(x) ? null : needTry(() => needFlat([run.eval(x, { env: new Map(), sources: [] })]));
    const out = new Map();
    for (const row of head.rows) {
      const ctx = { env: new Map([[head.alias, row]]), sources: [head] };
      let v;
      // An attribute of an object not read yet: it is asked for, the rows wait for its value.
      try { v = x.type === 'CompoundIdentifier' ? run.field(x.parts, ctx) : run.eval(x, ctx); } catch (error) { if (error && error.kind === 'field') s.wait = true; return null; }
      if (!v) return null;
      if (!qIsNull(v)) out.set(qValueKey(v), v);
    }
    return needFlat([...out.values()]);
  };
  const truth = (x) => needTry(() => { const v = run.eval(x, { env: new Map(), sources: [] }); return v && v.k === 'bool' ? v.v : null; });
  if (e.type === 'BinaryOp' && e.operator === 'AND') return needAnd(e).flatMap((x) => needCond(run, x, s, known, bare, only) || []);
  if (e.type === 'BinaryOp' && e.operator === 'OR') {
    // «&БезОтбора ИЛИ Т.Склад = &Склад»: the side known decides; «Т.А = &А ИЛИ Т.А = &Б» is a list.
    const [l, r] = [truth(e.left), truth(e.right)];
    if (l === true || r === true) return null;
    if (l === false) return needCond(run, e.right, s, known, bare, only);
    if (r === false) return needCond(run, e.left, s, known, bare, only);
    const [a, b] = [needCond(run, e.left, s, known, bare, only), needCond(run, e.right, s, known, bare, only)];
    if (!a || !b || a.length !== 1 || b.length !== 1 || ![a[0], b[0]].every((c) => c.op === 'in' || c.op === 'hier') || a[0].f.toLowerCase() !== b[0].f.toLowerCase()) return null;
    return [{ ...a[0], op: a[0].op === b[0].op ? a[0].op : 'hier', v: [...a[0].v, ...b[0].v] }];
  }
  if (e.type === 'BinaryOp' && NEED_FLIP[e.operator]) {
    for (const [x, y, op] of [[e.left, e.right, e.operator], [e.right, e.left, NEED_FLIP[e.operator]]]) {
      const f = own(x), v = f && values(y);
      if (!v) continue;
      if (op === '=') return [{ f, op: 'in', v }];
      if (v.length === 1 && /^[dn]$/.test(v[0][0])) return [{ f, op: NEED_OPS[op], v }];
    }
    return null;
  }
  if (e.type === 'Between') {
    const f = own(e.expression), [a, b] = f ? [values(e.from), values(e.to)] : [];
    return [[a, 'ge'], [b, 'le']].filter(([v]) => v && v.length === 1 && /^[dn]$/.test(v[0][0])).map(([v, op]) => ({ f, op, v }));
  }
  if (e.type === 'In' && !e.not) {
    const tuple = e.expression.type === 'Tuple' ? e.expression.items : [e.expression], fields = tuple.map(own);
    if (!Array.isArray(e.values) && needTied(run, e.values, s)) return needExists(e, own);
    if (!fields.some(Boolean)) return null;
    let columns;
    if (Array.isArray(e.values)) {
      if (tuple.length > 1) return null;
      const all = e.values.map(values);
      if (all.includes(null)) return null;
      columns = [all.flat()];
    } else {
      const rows = needTry(() => run.select(e.values).rows);
      if (!rows) { s.blind = true; return null; }
      columns = tuple.map((_, i) => needFlat(rows.map((r) => [...r.values()][i]).filter((v) => !qIsNull(v))));
    }
    return fields.map((f, i) => f && columns[i] && { f, op: e.inHierarchy ? 'hier' : 'in', v: columns[i] }).filter(Boolean);
  }
  const not = e.type === 'UnaryOp' && /^(NOT|НЕ)$/i.test(e.operator), f = own(not ? e.operand : e);
  return f ? [{ f, op: 'in', v: [['b', !not]] }] : null;
}
// A field without a name of its source is of this one: no source is called so, and no other one has it.
function needLonely(run, s, name, only) {
  if ((s.all || []).some((x) => x.alias === name) || (run.outer && [run.outer, run.outer.outer].some((o) => o && o.sources.some((x) => x.alias === name)))) return false;
  if (only) return true;
  const has = (x) => {
    if (x.src.type !== 'Table' || !NEED_TABLE.test(x.src.name)) return s.lost.has(x.alias) || (x.columns || []).some((c) => c.toLowerCase() === name);
    return (needTry(() => run.env.meta && run.env.meta(x.src.name.split('.').slice(0, 2).join('.'))) || []).some((f) => f.name.toLowerCase() === name);
  };
  return has(s) && !s.all.some((x) => x !== s && has(x));
}
// A nested query takes fields of the query it stands in: it has no rows of its own.
function needTied(run, q, s) {
  const inner = new Set(), walk = (x) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (x.source && x.source.type && x.source.type !== 'JoinedTable') inner.add(qAliasOf(x));
    for (const v of Object.values(x)) walk(v);
  };
  walk(q);
  return [...needHeads(q)].some((h) => !inner.has(h) && s.all.some((x) => x.alias === h));
}
// ИСТИНА В (ВЫБРАТЬ ИСТИНА ИЗ Документ.Заказ КАК О ГДЕ Т.Регистратор = О.Ссылка): there is such a row, the base looks itself.
function needExists(e, own) {
  const q = e.values, yes = (x) => x && x.type === 'Literal' && x.value === true, from = q.from || [], c = from[0];
  if (!yes(e.expression) || q.unions?.length || q.groupBy?.length || q.having || from.length !== 1 || (c.joins || []).length || c.source.type !== 'Table' || !NEED_TABLE.test(c.source.name) || (c.source.params || []).length) return null;
  if (q.fields.length !== 1 || !yes(q.fields[0].expression) || (/^(регистр|[a-z]+register)/i.test(c.source.name) && c.source.name.split('.').length > 2)) return null;
  const alias = qAliasOf(c), its = (x) => (x && x.type === 'CompoundIdentifier' && x.parts.length === 2 && x.parts[0].toLowerCase() === alias && NEED_FIELD.test(x.parts[1]) && !NEED_NOT_FIELD.test(x.parts[1]) ? x.parts[1] : null);
  const pairs = [], parts = needAnd(q.where);
  for (const p of parts) for (const [x, y] of p.type === 'BinaryOp' && p.operator === '=' ? [[p.left, p.right], [p.right, p.left]] : []) { const f = its(y) && own(x); if (f) { pairs.push([f, its(y)]); break; } }
  return pairs.length ? [{ f: pairs[0][0], op: 'has', v: [['t', c.source.name], ...pairs.map(([f, g]) => ['p', f + '=' + g])], ...(pairs.length < parts.length ? { loose: true } : {}) }] : null;
}
// The aliases whose rows a condition of ГДЕ compares: NULL of a join without a pair does not pass it.
function needFirm(where) {
  const out = new Set(), add = (x) => { if (x && x.type === 'CompoundIdentifier') out.add(x.parts[0].toLowerCase()); };
  for (const e of needAnd(where)) {
    if (e.type === 'BinaryOp' && (NEED_FLIP[e.operator] || e.operator === '<>')) { add(e.left); add(e.right); }
    else if ((e.type === 'In' || e.type === 'Between') && !e.not) add(e.expression);
  }
  return out;
}
// ВЫБРАТЬ ПЕРВЫЕ N of one table, its conditions all told to the base: N rows in the order asked are enough. null — not so.
function needFirst(q, s, parts, cond) {
  const top = Number(q.top);
  if (!Number.isSafeInteger(top) || top < 1 || q.distinct || q.autoOrder || (q.groupBy && q.groupBy.length) || q.having || (q.unions && q.unions.length && q.orderBy)) return null;
  if (/"type":"Aggregate"/.test(JSON.stringify(q.fields))) return null;
  if (!needAnd(q.where).every((e) => e.type !== 'BinaryOp' || e.operator !== 'OR' ? (cond(e) || []).length && !cond(e).some((c) => c.loose) : false)) return null;
  const order = [];
  for (const o of q.orderBy || []) {
    let x = o.expression;
    const named = x.type === 'Identifier' && (q.fields || []).find((f) => f.alias && f.alias.toLowerCase() === x.name.toLowerCase());
    if (named) x = named.expression;
    const p = x.type === 'Identifier' ? [x.name] : x.type === 'CompoundIdentifier' ? (x.parts[0].toLowerCase() === s.alias ? x.parts.slice(1) : x.parts) : null;
    if (!p || p.length !== 1 || !NEED_FIELD.test(p[0]) || NEED_NOT_FIELD.test(p[0]) || o.hierarchy) return null;
    order.push({ f: p[0], desc: o.direction === 'Desc' });
  }
  return { top, order };
}
// The fields a query may take of a table: every name it has in it, with those rows are known and looked up by. Nothing — it takes all (*).
const NEED_ALWAYS = ['ссылка', 'номерстроки', 'наименование', 'код', 'дата', 'номер', 'проведен', 'этогруппа', 'родитель', 'владелец', 'пометкаудаления', 'предопределенный', 'имяпредопределенныхданных',
  'период', 'регистратор', 'активность', 'виддвижения'];
const NEED_NAMES = new WeakMap();
function needFields(q, meta) {
  let names = NEED_NAMES.get(q);
  if (names === undefined) {
    names = new Set(NEED_ALWAYS);
    const add = (n) => { if (/\*/.test(n)) names = null; else if (names) names.add(n.toLowerCase()); };
    const walk = (x) => {
      if (!names || !x || typeof x !== 'object') return;
      if (Array.isArray(x)) { for (const one of x) walk(one); return; }
      if (x.type === 'Identifier') add(x.name);
      else if (x.type === 'CompoundIdentifier') x.parts.forEach(add);
      else if (x.type === 'RawExpression') names = null;
      else for (const [k, v] of Object.entries(x)) {
        if (typeof v === 'string') { if (k === 'member') add(v); else if (k === 'expression' && x.type !== 'Aggregate') names = null; }
        else walk(v);
      }
    };
    walk(q);
    NEED_NAMES.set(q, names);
  }
  return names ? { fields: [...names, ...(meta || []).filter((f) => f.dimension).map((f) => f.name.toLowerCase())] } : {};
}
// The aliases an expression takes fields of.
function needHeads(x, out = new Set()) {
  if (!x || typeof x !== 'object') return out;
  if (Array.isArray(x)) { for (const one of x) needHeads(one, out); return out; }
  if (x.type === 'FunctionCall' && /^(ЗНАЧЕНИЕ|VALUE)$/i.test(x.name)) return out;
  if (x.type === 'CompoundIdentifier') out.add(x.parts[0].toLowerCase());
  else for (const [k, v] of Object.entries(x)) if (k !== 'type' && v && typeof v === 'object') needHeads(v, out);
  return out;
}
// The values told to the base, a list spread; null when one of them cannot be told.
function needFlat(list) {
  const out = [];
  for (const v of list) {
    if (v && v.k === 'array') { const inner = needFlat(v.items.map((i) => (i && i.k === 'struct' ? [...i.map.values()][0]?.value : i))); if (!inner) return null; out.push(...inner); continue; }
    const x = needValue(v);
    if (!x) return null;
    out.push(x);
  }
  return out;
}

// Т.Номенклатура.ВидНоменклатуры, Т.Ссылка.Товары, ПРЕДСТАВЛЕНИЕ(Т.Склад): the objects of the references the rows hold.
function needPaths(run, q, known, only, needs) {
  const paths = new Map(), add = (p, shown = false) => paths.set(p.join('.').toLowerCase() + (shown ? '()' : ''), { p, shown });
  const where = [q.fields, q.where, q.groupBy, q.having, q.orderBy, (q.from || []).flatMap((c) => (c.joins || []).map((j) => j.on)), known.flatMap((s) => s.src.params || [])];
  qEachPath(where, (p) => add(p));
  const shown = (x) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.forEach(shown); return; }
    if (x.type === 'FunctionCall' && /^(ПРЕДСТАВЛЕНИЕ|PRESENTATION|ПРЕДСТАВЛЕНИЕССЫЛКИ|REFPRESENTATION)$/i.test(x.name) && x.args && x.args[0] && /Identifier$/.test(x.args[0].type)) add(x.args[0].parts || [x.args[0].name], true);
    for (const [k, v] of Object.entries(x)) if (k !== 'type' && v && typeof v === 'object') shown(v);
  };
  shown(where);
  for (const { p, shown: last } of paths.values()) {
    const s = known.find((k) => k.alias === p[0].toLowerCase()) || (only ? known[0] : null);
    if (!s) continue;
    const rest = s.alias === p[0].toLowerCase() ? p.slice(1) : p, steps = last ? [...rest, 'Представление'] : rest;
    if (steps.length < 2) continue;
    const sections = new Map();
    for (const row of s.rows) {
      let v = row.get(steps[0].toLowerCase());
      for (let i = 1; i < steps.length && v && v.k === 'mdenum' && !qEmptyRef(v) && !/^перечислени/i.test(v.text); i++) {
        const name = refSpelling(v.text).split('.').slice(0, 2).join('.'), type = needSingular(name), table = needTry(() => run.env.table(tableKey(name)));
        if (type && !/^представление$/i.test(steps[i]) && needTry(() => run.env.meta(type + '.' + steps[i]))) {
          const x = needValue(v), key = type + '.' + steps[i];
          if (x) { if (!sections.has(key)) sections.set(key, []); sections.get(key).push(x); }
          break;
        }
        const own = table && needTry(() => run.rowOf(table, v));
        if (!own) { needs.object(v.text); break; }
        v = own.get(steps[i].toLowerCase());
        if (v === undefined && type && run.env.partial && run.env.partial(type, steps[i])) needs.object(refSpelling(own.get('ссылка')?.text || ''));
      }
    }
    for (const [table, refs] of sections) needs.rows(table, [{ f: 'Ссылка', op: 'in', v: refs }]);
  }
}
const NEED_KIND = { 'Справочники': 'Справочник', 'Документы': 'Документ', 'ПланыВидовХарактеристик': 'ПланВидовХарактеристик', 'ПланыСчетов': 'ПланСчетов', 'ПланыВидовРасчета': 'ПланВидовРасчета', 'ПланыОбмена': 'ПланОбмена', 'БизнесПроцессы': 'БизнесПроцесс', 'Задачи': 'Задача' };
function needSingular(name) { const [kind, own] = name.split('.'); return NEED_KIND[kind] ? NEED_KIND[kind] + '.' + own : null; }
