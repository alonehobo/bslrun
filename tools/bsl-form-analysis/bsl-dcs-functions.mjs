// The functions of the composition language that count over the groups of a report (ВычислитьВыражение and its kin), the
// arrays and tables of values they make, the plain functions of numbers and strings, and the functions of common modules.
// The rules are from the reports 1C 8.5.4 itself put out, see bsl-dcs-functions.1c.json.
import { decNum, decOp, decQualify, decRound } from './bsl-builtins.mjs';
import { dcEval, dcParse, dcKey, dcOrder, dcUnknown, dcFail, dcListParts, dcNull, dcSpoil } from './bsl-dcs.mjs';
import { qLikeRegex } from './query-run.mjs';

// ---------- the text of an expression ----------
// The parser is that of the query language: what is written otherwise in the composition language goes to it under other names.
const DF_TEXT = /"(?:[^"]|"")*"|(?<![\p{L}\d_.&])(Массив|Array|ТаблицаЗначений|ValueTable)(\s*\(\s*)(?:Различные|Distinct)(?=[\s(])|(?<![\p{L}\d_.&])([\p{L}_][\p{L}\d_]*(?:\.[\p{L}_][\p{L}\d_]*)+)(?=\s*\()|(?<![\p{L}\d_.&])(Выразить|Cast|Упорядочить|Order)(?=\s*\()|,(?=\s*[,)])|\((?=\s*,)|%/giu;
export const dcQueryText = (text) => text.replace(DF_TEXT, (x, listed, open, outside, own) => (listed ? listed + '_Р_' + open : outside ? outside.replace(/\./g, '_ТЧК_') : own ? own + '_Ф_' : x === ',' ? ', NULL' : x === '(' ? '(NULL' : x === '%' ? '/ _ОСТ_ *' : x));

const DF_EVAL = /^(вычислитьвыражение|evalexpression)$/, DF_ARRAY = /^(вычислитьвыражениесгруппировкоймассив|evalexpressionwithgrouparray)$/, DF_TABLE = /^(вычислитьвыражениесгруппировкойтаблицазначений|evalexpressionwithgroupvaluetable)$/;
const DF_LISTS = /^(массив|array|таблицазначений|valuetable|свернуть|groupby|упорядочить|order|получитьчасть|getpart|вычислитьвыражениесгруппировкоймассив|evalexpressionwithgrouparray|вычислитьвыражениесгруппировкойтаблицазначений|evalexpressionwithgroupvaluetable)$/;
/** Whether a call gives a list of values: an aggregate over it is over its elements. */
export const dcGivesList = (e) => !!e && e.type === 'FunctionCall' && DF_LISTS.test(e.name.toLowerCase());
const dfSaid = (e) => (e && e.type === 'Literal' && e.valueType === 'string' ? String(e.value) : null);
const dfList = (h, text) => dcListParts(text).filter((t) => t.trim()).map((t) => dcParse(h, t.replace(/\s(?:КАК|AS)\s+[\p{L}_][\p{L}\d_]*\s*$/iu, '')));
const dfOrder = (h, text) => dcListParts(text).filter((t) => t.trim()).map((t) => { const m = /\s(Возр|Убыв|Asc|Desc)\s*$/i.exec(t); return { expr: dcParse(h, m ? t.slice(0, m.index) : t), desc: !!m && /^(убыв|desc)$/i.test(m[1]) }; });
const dfLimit = (h, text) => { const m = /^\s*(?:ОграничивающееЗначение|BoundaryValue)\s*\(([\s\S]*)\)\s*$/i.exec(text); return m ? dcParse(h, m[1]) : null; };
/** The real names back, and the expressions written inside strings parsed: the fields they name are those of the expression. */
export function dcMarkCalls(h, e) {
  if (!e || typeof e !== 'object') return e;
  if (Array.isArray(e)) { e.forEach((x) => dcMarkCalls(h, x)); return e; }
  for (const x of Object.values(e)) if (x && typeof x === 'object') dcMarkCalls(h, x);
  // «А % Б» went to the parser as «А / _ОСТ_ * Б».
  if (e.type === 'BinaryOp' && e.operator === '*' && e.left.type === 'BinaryOp' && e.left.operator === '/' && e.left.right.name === '_ОСТ_') { e.operator = '%'; e.left = e.left.left; return e; }
  if (e.type !== 'FunctionCall') return e;
  if (e.name.includes('_ТЧК_')) { e.name = e.name.replace(/_ТЧК_/g, '.'); e.outside = true; return e; }
  if (/_Р_$/.test(e.name)) { e.name = e.name.slice(0, -3); e.distinct = true; }
  if (/_Ф_$/.test(e.name)) e.name = e.name.slice(0, -3);
  const l = e.name.toLowerCase(), said = (i) => dfSaid(e.args[i]), given = (i) => { const t = said(i); return t && t.trim() ? t : null; };
  // A value of the configuration is not a field.
  if (/^(значение|value)$/.test(l) && e.args.length === 1 && e.args[0].type === 'CompoundIdentifier') { const text = e.args[0].parts.join('.'); delete e.name; delete e.args; return Object.assign(e, { type: 'DcValue', text }); }
  if (/^(местовпорядке|rank)$/.test(l) && given(0)) e.sort = dfOrder(h, given(0));
  if (/^(классификацияabc|classificationabc)$/.test(l) && given(0)) e.inner = dcParse(h, given(0));
  if (DF_EVAL.test(l) && said(0) !== null) {
    e.inner = dcParse(h, said(0));
    if (given(5)) e.sort = dfOrder(h, given(5));
    e.limits = [3, 4].map((i) => (given(i) ? dfLimit(h, given(i)) : null));
  }
  if ((DF_ARRAY.test(l) || DF_TABLE.test(l)) && said(0) !== null) {
    e.inner = DF_TABLE.test(l) ? dfList(h, said(0)) : dcParse(h, said(0));
    e.by = given(1) ? dfList(h, given(1)) : [];
    e.tests = [2, 3].map((i) => (given(i) ? dcParse(h, given(i)) : null));
  }
  return e;
}
/** ПараметрыДанных.Имя in the expression of a resource is &Имя; in that of a calculated field there is no such field. */
export function dcDataParams(e) {
  if (!e || typeof e !== 'object') return e;
  if (e.type === 'CompoundIdentifier' && e.parts.length === 2 && /^(параметрыданных|dataparameters)$/i.test(e.parts[0])) { const name = e.parts[1]; delete e.parts; return Object.assign(e, { type: 'Parameter', name }); }
  Object.values(e).forEach(dcDataParams);
  return e;
}
/** Whether an expression looks at the other records of its group or at the groups above. */
export const dcLooksAround = (e) => { let yes = false; const go = (x) => { if (yes || !x || typeof x !== 'object') return; if (x.type === 'FunctionCall' && (DF_EVAL.test(x.name.toLowerCase()) || DF_PLACE.test(x.name))) { yes = true; return; } Object.values(x).forEach(go); }; go(e); return yes; };

// ---------- the places of the records ----------
/**
 * Where the records of a report stand: for the rows of a record — its group, the records beside it in their order, the record
 * above. The overall totals are the place over the outer records, `list` are those.
 */
export function dcPlaces() {
  const at = new WeakMap();
  const places = {
    of: (rows) => at.get(rows) || null,
    // Records left alone in a folder stand where it does.
    same(rows, as) { const p = at.get(as); if (p) at.set(rows, p); },
    put(el, nodes, up) { for (const n of nodes) at.set(n.rows, { rows: n.rows, el, up: places.of(up) }); },
    // All of them in their order; put out are only the first ones, when their number is limited.
    order(nodes, keys, most = 0) { const list = nodes.map((n) => at.get(n.rows)), shown = most > 0 ? list.slice(0, most) : list; list.forEach((p, i) => { p.list = list; p.shown = shown; p.i = i; p.keys = keys; }); },
    root(el, nodes, rows, outer = null) {
      const first = nodes.find((n) => at.get(n.rows)), list = first ? at.get(first.rows).list : [], p = { rows, el: el || { by: [] }, root: true, outer, list, up: null, keys: list.length ? list[0].keys : [] };
      for (const q of list) q.up = p;
      at.set(rows, p);
      return p;
    },
  };
  return places;
}
// How deep a record is: those of the outer groups are at 0, a table inside a group goes on from it.
const dfLevel = (p) => { let n = 0; for (; !p.root; p = p.up || dcUnknown()) n++; return (p.outer ? dfLevel(p.outer) + 1 : 0) + Math.max(0, n - 1); };
const dfNamed = (p, names) => (!!p.el.name && names.length === 1 && p.el.name.toLowerCase() === names[0]) || (p.el.by.length > 0 && names.every((n) => p.el.by.includes(n)));

// ---------- over the groups ----------
const DF_PLACE = /^(номерпопорядку(?:вгруппировке)?|(?:group)?serialnumber|уровень(?:вгруппировке)?|level(?:ingroup)?|местовпорядке|rank|классификацияabc|classificationabc)$/i;
const dfWord = (h, e, i, ctx) => { const x = e.args[i]; if (!x) return ''; const v = dcEval(h, x, ctx); return dcNull(v) ? '' : v.k === 'str' ? v.v.trim() : dcUnknown(`параметр функции «${e.name}»`); };
const DF_GRAND = /^(общийитог|grandtotal)$/i, DF_NULL = { k: 'null' };
const dfOver = (h, e, ctx, rows, num = null) => dcEval(h, e, { ...ctx, row: null, here: null, group: rows, at: null, across: null, num });
// Fields of an expression outside its aggregates.
const dfBare = (e, out = []) => { if (!e || typeof e !== 'object' || e.type === 'Aggregate') return out; if (Array.isArray(e)) { e.forEach((x) => dfBare(x, out)); return out; } if (e.type === 'Identifier') out.push(e.name.toLowerCase()); else if (e.type === 'CompoundIdentifier') out.push(e.parts.join('.').toLowerCase()); else Object.values(e).forEach((x) => dfBare(x, out)); return out; };
function dfEvaluate(h, e, ctx) {
  const word = (i) => dfWord(h, e, i, ctx);
  const inner = e.inner || (() => { const t = dcEval(h, e.args[0], ctx); return t.k === 'str' ? dcParse(h, t.v) : dcUnknown(); })();
  const group = word(1), type = word(2), from = word(3), to = word(4), alike = word(7);
  if (word(6)) dcUnknown('упорядочивание иерархии в функции «ВычислитьВыражение»');
  const own = ctx.group || (ctx.row ? [ctx.row] : []);
  if (DF_GRAND.test(group)) return from || to ? DF_NULL : ctx.all ? dfOver(h, inner, ctx, ctx.all) : dcUnknown();
  if (!group && !type && !from && !to && !ctx.at && !ctx.across && !DF_NUMBER_IN(inner)) return dfOver(h, inner, ctx, own);
  if (!ctx.at && !ctx.across) dcUnknown(`функция «${e.name}» вне группировок отчёта`);
  // The group named: that of the record or one above it, down the report first, then across.
  const names = group ? dcListParts(group).map((n) => n.trim().toLowerCase()) : [];
  const find = (p) => { for (; p; p = p.up) if (!names.length || dfNamed(p, names)) return p; return null; };
  let p = find(ctx.at), other = ctx.across;
  if (!p) { p = find(ctx.across); other = p ? ctx.at : other; if (!ctx.at) other = null; }
  if (!p) { if (ctx.inside) dcUnknown(`группировка «${group}» снаружи таблицы в функции «${e.name}»`); return DF_NULL; }
  const cut = (rows) => { if (!other || other.root && !other.up && other.rows.length >= ctx.count) return rows; const has = new Set(other.rows); return rows.filter((r) => has.has(r)); };
  if (DF_GRAND.test(type)) while (p.up && p.el.tree && p.up.el.tree === p.el.tree) p = p.up;
  if (/^(общийитог|grandtotal|иерархия|hierarchy)$/i.test(type)) return dfOver(h, inner, ctx, cut(p.root ? p.rows : p.shown ? p.shown.flatMap((q) => q.rows) : dcUnknown(`функция «${e.name}» вне группировок отчёта`)));
  if (type && !/^(группировка|group|группировканересурса|nonresourcegroup)$/i.test(type)) dcUnknown(`тип расчёта «${type}»`);
  if (!from && !to) return dfOver(h, inner, ctx, cut(p.rows), p === ctx.at || p.el !== (ctx.across || {}).el ? p : null);
  if (!p.list) dcUnknown(`функция «${e.name}» вне группировок отчёта`);
  // The records of the group in the order asked for, or their own.
  let list = p.list, keys = null;
  if (e.sort) {
    if (e.sort.some((s) => dfBare(s.expr).some((l) => !(p.el.all || p.el.by).some((b) => l === b || l.startsWith(b + '.'))))) return DF_NULL;
    keys = new Map(list.map((q) => [q, e.sort.map((s) => dfOver(h, s.expr, ctx, q.rows))]));
    const beside = (a, b) => { for (let j = 0; j < e.sort.length; j++) { const c = dcOrder(h, keys.get(a)[j], keys.get(b)[j]); if (c) return e.sort[j].desc ? -c : c; } return 0; };
    list = [...list].sort(beside);
  } else if (word(5)) dcUnknown(`порядок в функции «${e.name}»`);
  const n = list.length, i = p.root ? 0 : list.indexOf(p), last = p.root ? n - 1 : i;
  const bound = (text, k) => {
    if (!text) return k ? last : i;
    switch (text.toLowerCase()) {
      case 'первая': case 'first': return 0;
      case 'последняя': case 'last': return n - 1;
      case 'текущая': case 'current': return k ? last : i;
      case 'предыдущая': case 'previous': return i - 1;
      case 'следующая': case 'next': return last + 1;
    }
    const x = e.limits && e.limits[k];
    if (!x) dcUnknown(`граница «${text}» в функции «${e.name}»`);
    const v = dfOver(h, x, ctx, own), given = keys ? list.map((q) => keys.get(q)[0]) : p.keys && p.keys.values && list.length ? list.map((q) => p.keys.values.get(q.rows)) : null, desc = keys ? e.sort[0].desc : p.keys && p.keys.desc;
    if (!given || given.some((q) => !q)) dcUnknown(`граница «${text}» в функции «${e.name}»`);
    const side = given.map((q) => (desc ? -1 : 1) * dcOrder(h, q, v));
    if (!k) { const first = side.findIndex((c) => c >= 0); return first < 0 ? n : first; }
    let end = -1;
    side.forEach((c, j) => { if (c <= 0) end = j; });
    return end;
  };
  let a = bound(from, 0), b = bound(to, 1);
  if (alike && !/^(отдельно|separately)$/i.test(alike)) {
    if (!/^(вместе|together)$/i.test(alike) || !keys) dcUnknown(`одинаковые значения порядка «${alike}»`);
    const same = (x, y) => keys.get(list[x]).every((v, j) => dcOrder(h, v, keys.get(list[y])[j]) === 0);
    if (a >= 0 && a < n) while (a > 0 && same(a - 1, a)) a--;
    if (b >= 0 && b < n) while (b < n - 1 && same(b + 1, b)) b++;
  }
  return dfOver(h, inner, ctx, a > b ? [] : cut(list.slice(Math.max(0, a), b + 1).flatMap((q) => q.rows)));
}
const DF_NUMBER = /^(номерпопорядкувгруппировке|groupserialnumber)$/i;
const DF_NUMBER_IN = (e) => e.type === 'FunctionCall' && DF_NUMBER.test(e.name);

// The records a record is ranked among: those put out beside it, with what they have in this column (or in this row).
function dfAmong(h, e, ctx, group) {
  const names = group ? dcListParts(group).map((n) => n.trim().toLowerCase()) : [], find = (p) => { for (; p; p = p.up) if (!names.length || dfNamed(p, names)) return p; return null; };
  if (!ctx.at && !ctx.across) dcUnknown(`функция «${e.name}» вне группировок отчёта`);
  let p = find(ctx.at), other = ctx.across;
  if (!p) { p = find(ctx.across); other = p ? ctx.at : null; }
  if (!p || p.root) return null;
  const has = other ? new Set(other.rows) : null, list = (p.shown || dcUnknown(`функция «${e.name}» вне группировок отчёта`)).map((q) => ({ q, rows: has ? q.rows.filter((r) => has.has(r)) : q.rows })), i = list.findIndex((x) => x.q === p);
  return i < 0 ? null : { list, i };
}
function dfRank(h, e, ctx) {
  if (!e.sort) dcUnknown(`порядок функции «${e.name}»`);
  const among = dfAmong(h, e, ctx, dfWord(h, e, 2, ctx));
  if (!among) return DF_NULL;
  // An empty crossing takes part when there is a value for it: a number of records is 0, a sum is none.
  const keys = among.list.map((x) => e.sort.map((s) => dfOver(h, s.expr, ctx, x.rows))), own = keys[among.i], none = (k, i) => !among.list[i].rows.length && dcNull(k[0]);
  if (none(own, among.i)) return DF_NULL;
  const before = (k) => { for (let j = 0; j < e.sort.length; j++) { const c = dcOrder(h, k[j], own[j]); if (c) return e.sort[j].desc ? c > 0 : c < 0; } return false; };
  return h.num(keys.filter((k, i) => !none(k, i) && before(k)).length + 1);
}
// With shares given the next class begins at the record before which the share of the class is used up, one class at a record; without them those not below the average are of
// the first class, then those not below the average of the rest, and so on.
function dfClass(h, e, ctx) {
  if (!e.inner) dcUnknown(`выражение функции «${e.name}»`);
  const n = dcEval(h, e.args[1], ctx), text = dfWord(h, e, 2, ctx), shares = text ? dcListParts(text).map((t) => Number(t.trim().replace(',', '.'))) : null, wrong = () => dcFail(h, `Неверные параметры "${e.name}"`);
  if (n.k !== 'num' || !Number.isInteger(n.v) || n.v < 1) dcUnknown();
  if (shares && (shares.length !== n.v - 1 || shares.some((x, i) => !(x > (i ? shares[i - 1] : 0)) || x > 100))) wrong();
  const among = dfAmong(h, e, ctx, dfWord(h, e, 3, ctx));
  if (!among) return DF_NULL;
  let left = among.list.map((x, i) => { const v = dfOver(h, e.inner, ctx, x.rows); return { i, v: v.k === 'num' ? Number(v.v) : dcNull(v) ? null : dcUnknown(`значение функции «${e.name}»`) }; });
  if (left[among.i].v === null) return DF_NULL;
  // An empty crossing counts in the average, without a class of its own.
  const sum = (list) => list.reduce((s, x) => s + x.v, 0);
  if (shares) {
    const whole = sum(left);
    let done = 0, c = 0;
    if (!whole) dcUnknown(`итог функции «${e.name}»`);
    for (const x of left.filter((q) => q.v !== null).sort((a, b) => b.v - a.v || a.i - b.i)) { if (c < shares.length && done / whole * 100 >= shares[c] - 1e-9) c++; if (x.i === among.i) return h.num(c + 1); done += x.v; }
  }
  for (let c = 1; c < n.v; c++) {
    const mean = left.length ? sum(left) / left.length : 0, near = Math.abs(mean) * 1e-12;
    if (left.some((x) => x.i === among.i && x.v >= mean - near)) return h.num(c);
    left = left.filter((x) => x.v !== null && x.v < mean - near);
  }
  return h.num(n.v);
}

// ---------- statistics ----------
const DF_STAT = { 'стандартноеотклонениегенеральнойсовокупности': 'sdp', stddevpop: 'sdp', 'стандартноеотклонениевыборки': 'sds', stddevsamp: 'sds', 'дисперсиягенеральнойсовокупности': 'vp', varpop: 'vp', 'дисперсиявыборки': 'vs', varsamp: 'vs',
  'ковариациягенеральнойсовокупности': 'cp', covarpop: 'cp', 'ковариациявыборки': 'cs', covarsamp: 'cs', 'корреляция': 'corr', corr: 'corr', 'регрессиянаклон': 'slope', regrslope: 'slope', 'регрессияотрезок': 'cut', regrintercept: 'cut', 'регрессияколичество': 'n', regrcount: 'n',
  'регрессияr2': 'r2', regrr2: 'r2', 'регрессиясреднееx': 'mx', regravgx: 'mx', 'регрессиясреднееy': 'my', regravgy: 'my', 'регрессияsxx': 'sxx', regrsxx: 'sxx', 'регрессияsyy': 'syy', regrsyy: 'syy', 'регрессияsxy': 'sxy', regrsxy: 'sxy' };
// A number of a double: its 15 digits, as 1C keeps those of a square root or a logarithm.
const dfDouble = (x) => { if (Number.isSafeInteger(x)) return { k: 'num', v: x }; const m = /^(-?)(\d)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(x.toExponential(14)), d = m[2] + (m[3] || ''), at = 1 + Number(m[4] || 0); const n = BigInt(m[1] + d), s = d.length - at; return s >= 0 ? decNum(n, s) : decNum(n * 10n ** BigInt(-s), 0); };
function dfStatistics(h, e, ctx, kind) {
  const two = !/^(sdp|sds|vp|vs)$/.test(kind);
  if (e.args.length !== (two ? 2 : 1)) dcUnknown();
  const each = (x) => (dcGivesList(x) ? dfItems(h, dcEval(h, x, ctx)).map((r) => r[0]) : (ctx.group || (ctx.row ? [ctx.row] : dcUnknown())).map((r) => dcEval(h, x, { ...dfPlain(ctx), row: r, group: null })));
  // y is the first of the two, x the second.
  let Y = each(e.args[0]), X = two ? each(e.args[1]) : Y;
  const kept = Y.map((v, i) => !dcNull(v) && !dcNull(X[i]));
  Y = Y.filter((_, i) => kept[i]); X = X.filter((_, i) => kept[i]);
  if ([...X, ...Y].some((v) => v.k !== 'num')) dcUnknown(`значение функции «${e.name}»`);
  const cut = (v) => decRound(v, 38), count = X.length, n = h.num(count), op = (o, a, b) => (o === '/' && Number(b.v) === 0 ? dcSpoil('Деление на 0') : cut(decOp(o, a, b) || dcUnknown())), sum = (list) => list.reduce((s, v) => op('+', s, v), h.num(0));
  if (kind === 'n') return n;
  if (!count) return DF_NULL;
  // 1C keeps 38 digits after the point here. The sum of the products less the product of the sums over the number of records.
  const over = (A, B, k) => op('/', op('-', sum(A.map((a, i) => op('*', a, B[i]))), op('/', op('*', sum(A), sum(B)), n)), h.num(k));
  const none = (v) => Number(v.v) === 0, root = (v) => dfDouble(Math.sqrt(Number(v.v)));
  if (/^(sds|vs|cs)$/.test(kind) && count < 2) return DF_NULL;
  switch (kind) {
    case 'vp': return over(Y, Y, count);
    case 'vs': return over(Y, Y, count - 1);
    case 'sdp': return root(over(Y, Y, count));
    case 'sds': return root(over(Y, Y, count - 1));
    case 'cp': return over(X, Y, count);
    case 'cs': return over(X, Y, count - 1);
    case 'mx': return op('/', sum(X), n);
    case 'my': return op('/', sum(Y), n);
    case 'sxx': return op('*', over(X, X, count), n);
    case 'syy': return op('*', over(Y, Y, count), n);
    case 'sxy': return op('*', over(X, Y, count), n);
    case 'corr': return op('/', over(X, Y, count), op('*', root(over(X, X, count)), root(over(Y, Y, count))));
    case 'slope': return op('/', over(X, Y, count), over(X, X, count));
    case 'cut': return none(over(X, X, count)) ? (count === 1 ? op('/', sum(Y), n) : dcSpoil('Деление на 0')) : op('-', op('/', sum(Y), n), op('*', op('/', over(X, Y, count), over(X, X, count)), op('/', sum(X), n)));
    case 'r2': { const vx = over(X, X, count), vy = over(Y, Y, count); if (none(vx)) return DF_NULL; if (none(vy)) return h.num(1); const c = op('/', over(X, Y, count), op('*', root(vx), root(vy))); return op('*', c, c); }
  }
  return dcUnknown();
}
const DF_MATH = { sqrt: [Math.sqrt, (x) => x < 0, 'Корень из отрицательного числа'], exp: [Math.exp], log: [Math.log, (x) => x <= 0, 'Неправильные параметры логарифмической функции'], log10: [Math.log10, (x) => x <= 0, 'Неправильные параметры логарифмической функции'],
  sin: [Math.sin], cos: [Math.cos], tan: [Math.tan], asin: [Math.asin, (x) => Math.abs(x) > 1, 'Неправильные параметры тригонометрической функции'], acos: [Math.acos, (x) => Math.abs(x) > 1, 'Неправильные параметры тригонометрической функции'], atan: [Math.atan] };

/** An aggregate inside an aggregate: 1C does not run such an expression. */
export const dcNests = (e) => { let yes = false; const go = (x) => { if (yes || !x || typeof x !== 'object') return; if (x.type === 'FunctionCall') { const l = x.name.toLowerCase(); if (DF_STAT[l]) { yes = true; return; } if (DF_EVAL.test(l)) return; } Object.values(x).forEach(go); }; go(e); return yes; };

// ---------- types ----------
const DF_TYPES = { 'число': 'Число', number: 'Число', 'строка': 'Строка', string: 'Строка', 'дата': 'Дата', date: 'Дата', 'булево': 'Булево', boolean: 'Булево' };
const DF_KIND = { num: 'Число', str: 'Строка', date: 'Дата', bool: 'Булево', null: 'Null', undef: 'Не определено' };
const dfTypeOf = (v) => { const name = DF_KIND[v.k] || dfKind(String(v.k === 'mdenum' ? v.text.split('.').slice(0, 2).join('.') : v.k === 'rec' ? v.type : '').toLowerCase()); return name ? { k: 'dctype', name } : dcUnknown('тип значения'); };
/** A type as the output writes it: that of a reference goes by the synonym of its object. */
export const dcTypeText = (h, v) => (Object.values(DF_KIND).includes(v.name) ? h.str(v.name) : dcUnknown('представление типа'));

// ---------- lists ----------
const dfTable = (rows) => ({ k: 'dcrows', rows });
// The rows of the group taken together by the expressions of the grouping.
function dfGrouped(h, e, ctx) {
  let rows = ctx.group || dcUnknown(`функция «${e.name}» вне итогов`);
  if (!e.inner) dcUnknown(`выражение функции «${e.name}», собранное на ходу`);
  const met = (v) => (v.k === 'bool' ? v.v : dcNull(v) ? false : dcUnknown());
  const test = (i) => { if (e.tests[i]) return e.tests[i]; const t = dfWord(h, e, i + 2, ctx); return t ? dcParse(h, t) : null; };
  if (!e.by.length && dfWord(h, e, 1, ctx)) dcUnknown(`группировка функции «${e.name}», собранная на ходу`);
  const each = test(0), whole = test(1), parts = new Map();
  if (each) rows = rows.filter((r) => met(dcEval(h, each, { ...ctx, row: r, group: null, at: null, across: null })));
  for (const r of rows) { const k = e.by.map((x) => dcKey(dcEval(h, x, { ...ctx, row: r, group: null, at: null, across: null }))).join('\u0001'); if (!parts.has(k)) parts.set(k, []); parts.get(k).push(r); }
  return [...parts.values()].filter((list) => !whole || met(dfOver(h, whole, ctx, list)));
}
const dfItems = (h, v) => (v.k === 'dcrows' ? v.rows : v.k === 'array' && !v.tabular && !v.conds.some(Boolean) ? v.items.map((x) => [h.force(x)]) : dcUnknown());
const dfBack = (h, was, rows) => (was.k === 'dcrows' ? dfTable(rows) : h.array(rows.map((r) => r[0])));
const dfOnce = (rows, at = null) => { const seen = new Set(); return rows.filter((r) => { const k = (at || r.map((_, i) => i)).map((i) => dcKey(r[i])).join('\u0001'); return !seen.has(k) && seen.add(k); }); };
const dfColumns = (t, wide) => dcListParts(t).map((x) => { const m = /^\s*(\d+)(?:\s+(Возр|Убыв|Asc|Desc))?\s*$/i.exec(x); if (!m || +m[1] < 1 || +m[1] > wide) dcUnknown('номера колонок таблицы значений'); return { i: m[1] - 1, desc: /^(убыв|desc)$/i.test(m[2] || '') }; });
const DF_BLANK = '<Пустое значение>';
/** A list as the output and СоединитьСтроки write it. */
export function dcListText(h, v, ctx, rowSep = '\n', columnSep = '; ') {
  const write = (x) => { if (dcNull(x)) return DF_BLANK; if (x.k === 'str') return x.v === '' ? DF_BLANK : x.v; const t = ['num', 'bool', 'date'].includes(x.k) ? h.text(x) : ctx && ctx.words ? ctx.words(x) : h.text(x); return t == null ? dcUnknown() : t === '' ? DF_BLANK : t; };
  return dfItems(h, v).filter((r) => v.k === 'dcrows' || !dcNull(r[0])).map((r) => r.map(write).join(columnSep)).join(rowSep);
}
const dfPlain = (ctx) => ({ ...ctx, at: null, across: null });

/** The value of a call; undefined — the function is not one of these. */
export function dcMoreCalls(h, e, ctx) {
  const name = e.name.toLowerCase(), N = DF_NULL, arg = (i) => (e.args[i] ? dcEval(h, e.args[i], ctx) : dcUnknown());
  if (e.outside) return dfOutside(h, e, ctx);
  if (DF_EVAL.test(name)) return dfEvaluate(h, e, ctx);
  if (/^(номерпопорядку|serialnumber)$/.test(name)) { const n = ctx.serial && ctx.serial(); return n ? h.num(n) : dcUnknown(`функция «${e.name}» вне строки отчёта`); }
  if (/^(уровень|level)$/.test(name)) return ctx.at || ctx.across ? h.num(dfLevel(ctx.at || ctx.across)) : dcUnknown(`функция «${e.name}»`);
  if (/^(уровеньвгруппировке|levelingroup)$/.test(name)) { let p = ctx.at || ctx.across, n = 0; for (; p && p.up && p.el.tree && p.up.el.tree === p.el.tree; p = p.up) n++; return h.num(n); }
  if (/^(местовпорядке|rank)$/.test(name)) return dfRank(h, e, ctx);
  if (/^(классификацияabc|classificationabc)$/.test(name)) return dfClass(h, e, ctx);
  if (DF_STAT[name]) return dfStatistics(h, e, ctx, DF_STAT[name]);
  if (DF_NUMBER.test(name)) { const p = ctx.num || ctx.at; return p && p.list ? h.num(p.root ? p.list.length + 1 : p.i + 1) : dcUnknown(`функция «${e.name}»`); }
  if (DF_ARRAY.test(name)) return h.array(dfGrouped(h, e, ctx).map((list) => dfOver(h, e.inner, ctx, list)));
  if (DF_TABLE.test(name)) return dfTable(dfGrouped(h, e, ctx).map((list) => e.inner.map((x) => dfOver(h, x, ctx, list))));
  // A plain function of one string or number: nothing of nothing.
  const text = (v) => (v.k === 'str' ? v.v : ['num', 'bool', 'date'].includes(v.k) ? h.text(v) : dcUnknown());
  const strings = (f, count = 1) => { const a = e.args.slice(0, count).map((_, i) => arg(i)); return a.length < count ? dcUnknown() : a.some(dcNull) ? N : f(...a); };
  const whole = (v) => (v.k === 'num' && Number.isInteger(v.v) ? v.v : dcUnknown());
  switch (name) {
    case 'массив': case 'array': case 'таблицазначений': case 'valuetable': {
      // Массив(ВычислитьВыражениеСГруппировкой…(…)): the list is counted once over the records, a table gives its first column.
      const of = /^(массив|array)$/.test(name) && e.args.length === 1 && !e.distinct ? e.args[0] : null;
      if (of && of.type === 'FunctionCall' && (DF_TABLE.test(of.name.toLowerCase()) || DF_ARRAY.test(of.name.toLowerCase()))) { const v = dcEval(h, of, ctx); return v.k === 'dcrows' ? h.array(v.rows.map((r) => r[0])) : v; }
      const rows = (ctx.group || dcUnknown(`функция «${e.name}» вне итогов`)).map((r) => e.args.map((x) => dcEval(h, x, { ...dfPlain(ctx), row: r, group: null }))), one = /^(массив|array)$/.test(name);
      if (one && e.args.length !== 1) dcUnknown();
      return dfBack(h, one ? {} : { k: 'dcrows' }, e.distinct ? dfOnce(rows) : rows);
    }
    case 'свернуть': case 'groupby': { const v = arg(0), rows = dfItems(h, v), t = dfWord(h, e, 1, ctx); return dfBack(h, v, dfOnce(rows, t ? dfColumns(t, rows.length ? rows[0].length : 99).map((c) => c.i) : null)); }
    case 'получитьчасть': case 'getpart': { const v = arg(0), rows = dfItems(h, v), t = dfWord(h, e, 1, ctx), at = t ? dfColumns(t, rows.length ? rows[0].length : 99) : null; return dfBack(h, v, at ? rows.map((r) => at.map((c) => r[c.i])) : rows); }
    case 'упорядочить': case 'order': {
      const v = arg(0), rows = dfItems(h, v), t = dfWord(h, e, 1, ctx);
      const keys = t ? dfColumns(t, rows.length ? rows[0].length : 99) : (rows[0] || []).map((_, i) => ({ i, desc: false }));
      return dfBack(h, v, [...rows].sort((a, b) => { for (const k of keys) { const c = dcOrder(h, a[k.i], b[k.i]); if (c) return k.desc ? -c : c; } return 0; }));
    }
    case 'соединитьстроки': case 'joinstrings': {
      const sep = (i, was) => { const v = e.args[i] ? arg(i) : N; return dcNull(v) ? was : v.k === 'str' ? v.v : dcUnknown(); };
      const v = dcGivesList(e.args[0]) ? arg(0) : h.array((ctx.group || dcUnknown(`функция «${e.name}» вне итогов`)).map((r) => dcEval(h, e.args[0], { ...dfPlain(ctx), row: r, group: null })));
      return h.str(dcListText(h, v, ctx, sep(1, '\n'), sep(2, '; ')));
    }
    case 'любой': case 'any': case 'каждый': case 'every': {
      const all = dcGivesList(e.args[0]) ? dfItems(h, arg(0)).map((r) => r[0]) : (ctx.group || dcUnknown()).map((r) => dcEval(h, e.args[0], { ...dfPlain(ctx), row: r, group: null }));
      const list = all.filter((v) => !dcNull(v)).map((v) => (v.k === 'bool' ? v.v : dcUnknown()));
      return !list.length ? N : h.bool(/^(любой|any)$/.test(name) ? list.some(Boolean) : list.every(Boolean));
    }
    case 'нстр': case 'nstr': return strings((v) => {
      if (v.k !== 'str') dcUnknown();
      const lang = (dfWord(h, e, 1, ctx) || 'ru').toLowerCase();
      for (const m of v.v.matchAll(/([\p{L}]+)\s*=\s*'((?:[^']|'')*)'|([\p{L}]+)\s*=\s*"((?:[^"]|"")*)"/gu)) if ((m[1] || m[3]).toLowerCase() === lang) return h.str(m[1] ? m[2].replace(/''/g, "'") : m[4].replace(/""/g, '"'));
      return h.str('');
    });
    case 'окр': case 'round': return e.args.length > 2 ? dcUnknown() : strings((v) => { if (v.k !== 'num') dcUnknown(); const n = e.args[1] ? whole(arg(1)) : 0; return decRound(v, n, 'up'); });
    case 'цел': case 'int': return strings((v) => (v.k === 'num' ? decRound(v, 0, 'trunc') : dcUnknown()));
    case 'длинастроки': case 'stringlength': return strings((v) => h.num(text(v).length));
    case 'врег': case 'upper': return strings((v) => h.str(text(v).toUpperCase()));
    case 'нрег': case 'lower': return strings((v) => h.str(text(v).toLowerCase()));
    case 'сокрлп': case 'trimall': return strings((v) => h.str(text(v).trim()));
    case 'сокрл': case 'triml': return strings((v) => h.str(text(v).trimStart()));
    case 'сокрп': case 'trimr': return strings((v) => h.str(text(v).trimEnd()));
    case 'лев': case 'left': return strings((v, n) => h.str(whole(n) > 0 ? text(v).slice(0, n.v) : ''), 2);
    case 'прав': case 'right': return strings((v, n) => h.str(whole(n) > 0 ? text(v).slice(-n.v) : ''), 2);
    case 'подстрока': case 'substring': return strings((v, a, n) => { const at = Math.max(1, whole(a)) - 1; return h.str(text(v).slice(at, at + Math.max(0, whole(n)))); }, 3);
    case 'стрнайти': case 'strfind': return e.args.length > 2 ? dcUnknown() : strings((v, x) => h.num(text(v).toLowerCase().indexOf(text(x).toLowerCase()) + 1), 2);
    case 'стрзаменить': case 'strreplace': return strings((v, a, b) => { const from = text(a), to = text(b); return h.str(from ? text(v).replace(new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu'), () => to) : text(v)); }, 3);
    case 'pow': return strings((a, b) => { if (a.k !== 'num' || b.k !== 'num') dcUnknown(); const r = Math.pow(a.v, b.v); return Number.isFinite(r) ? dfDouble(r) : dcUnknown(`значение функции «${e.name}»`); }, 2);
    case 'sqrt': case 'exp': case 'log': case 'log10': case 'sin': case 'cos': case 'tan': case 'asin': case 'acos': case 'atan': return strings((v) => {
      const [f, bad, words] = DF_MATH[name];
      if (v.k !== 'num') dcFail(h, `Неверные параметры "${e.name}"`);
      if (bad && bad(Number(v.v))) return dcSpoil(words);
      const r = f(Number(v.v));
      return Number.isFinite(r) ? dfDouble(r) : dcUnknown(`значение функции «${e.name}»`);
    });
    case 'типзначения': case 'valuetype': return dfTypeOf(arg(0));
    case 'тип': case 'type': { const t = dfWord(h, e, 0, ctx), l = t.toLowerCase(), name = DF_TYPES[l] || (/ссылка\.|ref\./i.test(l) ? null : dfKind(l)); return name ? { k: 'dctype', name } : dcFail(h, `Неверные параметры "Тип : ${t}"`); }
    case 'уникальныйидентификатор': case 'uuid': { const v = arg(0); return dcNull(v) || v.k === 'mdenum' && /\.(пустаяссылка|emptyref)$/i.test(v.text) ? N : v.k === 'rec' && v.uuid ? h.str(v.uuid) : dcUnknown('уникальный идентификатор ссылки'); }
    case 'выразить': case 'cast': return dfCast(h, e, arg(0), dfWord(h, e, 1, ctx));
    // A value without words of its own is what it was.
    case 'представление': case 'presentation': { if (e.args.length !== 1) dcUnknown(); const v = arg(0); if (dcNull(v) || ['str', 'num', 'bool', 'date'].includes(v.k)) return v; const t = ctx.words ? ctx.words(v) : h.text(v); return t == null ? dcUnknown('представление ссылки') : h.str(t); }
    default: return undefined;
  }
}
const DF_CAST = /^\s*(число|number|строка|string|дата|date|булево|boolean)\s*(?:\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\)\s*)?$/i;
function dfCast(h, e, v, type) {
  const m = DF_CAST.exec(type), kind = m && m[1].toLowerCase();
  if (!m) { if (v.k === 'mdenum' && /^[\p{L}]+\.[\p{L}\d_]+$/u.test(type)) { const own = v.text.split('.').slice(0, 2).join('.').toLowerCase(); if (dfKind(own) && dfKind(type.toLowerCase())) return dfKind(own) === dfKind(type.toLowerCase()) ? v : DF_NULL; } return dcNull(v) ? DF_NULL : dcUnknown(`приведение к типу «${type}»`); }
  if (/^(число|number)$/.test(kind)) return v.k !== 'num' ? DF_NULL : m[2] ? decQualify(v, +m[2], +(m[3] || 0)) : v;
  if (/^(строка|string)$/.test(kind)) return v.k !== 'str' ? DF_NULL : m[2] && +m[2] ? h.str(v.v.slice(0, +m[2])) : v;
  return v.k === (/^(дата|date)$/.test(kind) ? 'date' : 'bool') ? v : DF_NULL;
}
// «справочники.валюты» and «справочник.валюты» are one type.
const DF_ONE = Object.fromEntries(['справочник справочники catalog catalogs', 'документ документы document documents', 'перечисление перечисления enum enums', 'плансчетов планысчетов chartofaccounts chartsofaccounts', 'планвидовхарактеристик планывидовхарактеристик chartofcharacteristictypes chartsofcharacteristictypes', 'планвидоврасчета планывидоврасчета chartofcalculationtypes chartsofcalculationtypes', 'планобмена планыобмена exchangeplan exchangeplans', 'бизнеспроцесс бизнеспроцессы businessprocess businessprocesses', 'задача задачи task tasks'].flatMap((g) => g.split(' ').map((w) => [w, g.split(' ')[0]])));
const dfKind = (t) => { const [a, b] = t.replace(/ссылка(?=\.)|ref(?=\.)/i, '').split('.'); return DF_ONE[a] && b ? DF_ONE[a] + '.' + b : null; };

// Константы.Валюта.Получить(), Справочники.ВидыЦен.ДоступныеВидыЦен().
const DF_MANAGERS = /^(константы|constants|справочники|catalogs|документы|documents|перечисления|enums|планы\p{L}+|chartsof\p{L}+|exchangeplans|регистры\p{L}+|\p{L}+registers|отчеты|reports|обработки|dataprocessors|бизнеспроцессы|businessprocesses|задачи|tasks)$/iu;
// A function of a common module or of a manager: only when the processor was allowed to call them.
function dfOutside(h, e, ctx) {
  if (h.dcOutside === false) dcFail(h, `Синтаксическая ошибка "${e.name}"`);
  const parts = e.name.split('.'), manager = parts.length === 3 && DF_MANAGERS.test(parts[0]);
  if (!h.callModule || !h.dcOutside || (parts.length !== 2 && !manager)) dcUnknown(`функция «${e.name}» в выражении`);
  const args = e.args.map((x) => dcEval(h, x, ctx));
  if (args.some((v) => v.k === 'dcrows')) dcUnknown(`таблица значений в вызове «${e.name}»`);
  const [module, name] = parts, r = manager ? h.callManager(e.name, args) : h.callModule(module, name, args);
  if (r === null) dcFail(h, `Функция не найдена "${e.name}"`);
  if (!r || r.k === 'unknown' || r.k === 'lazy') dcUnknown(`функция «${e.name}» в выражении`);
  return r;
}
/** Whether an expression is a date with no time: the beginning of a day or of a longer period. */
export const dcDayOnly = (e) => !!e && e.type === 'FunctionCall' && /^(началопериода|beginofperiod)$/i.test(e.name) && !!e.args[1] && /^(день|day|неделя|week|декада|tendays|месяц|month|квартал|quarter|полугодие|halfyear|год|year)$/i.test(e.args[1].name || dfSaid(e.args[1]) || '');
export const dcLike = (h, e, ctx) => {
  const v = dcEval(h, e.expression, ctx), p = dcEval(h, e.pattern, ctx);
  if (dcNull(v) || dcNull(p)) return DF_NULL;
  const own = e.escape ? dcEval(h, e.escape, ctx) : null;
  if (v.k !== 'str' || p.k !== 'str' || own && own.k !== 'str') dcUnknown();
  const t = qLikeRegex(p.v, own ? own.v : '').test(v.v);
  return h.bool(e.not ? !t : t);
};

/** The digits after the point an expression always has, by its Выразить(…, "Число(n, m)"); null — it has no such type. */
export function dcScaleOf(e, fieldScale = () => null) {
  let cast = false;
  const go = (x) => {
    if (!x) return null;
    const both = (f) => { const a = go(x.left), b = go(x.right); return a === null || b === null ? null : f(a, b); };
    switch (x.type) {
      case 'Literal': { const m = x.valueType === 'number' ? /^\d+(?:\.(\d+))?$/.exec(x.raw ?? String(x.value)) : null; return m ? (m[1] || '').length : null; }
      case 'Identifier': case 'CompoundIdentifier': { const n = fieldScale(x.name || x.parts.join('.')); if (n !== null) cast = true; return n; }
      case 'UnaryOp': return x.operator === '-' || x.operator === '+' ? go(x.operand) : null;
      case 'BinaryOp': return x.operator === '+' || x.operator === '-' ? both(Math.max) : x.operator === '*' ? both((a, b) => a + b) : null;
      case 'Aggregate': return /^(Sum|Min|Max)$/.test(x.aggregateType) ? go(x.expression) : null;
      case 'CaseWhen': { const all = [...x.cases.map((c) => c.then), ...(x.else ? [x.else] : [])].map(go); return all.includes(null) ? null : Math.max(...all); }
      case 'FunctionCall': {
        const l = x.name.toLowerCase();
        if (l === 'естьnull' || l === 'isnull') { const a = go(x.args[0]), b = go(x.args[1]); return a === null || b === null ? null : Math.max(a, b); }
        const m = (l === 'выразить' || l === 'cast') && DF_CAST.exec(dfSaid(x.args[1]) || '');
        if (!m || !/^(число|number)$/i.test(m[1]) || !m[2]) return null;
        cast = true;
        return +(m[3] || 0);
      }
      default: return null;
    }
  };
  const n = go(e);
  return cast ? n : null;
}
