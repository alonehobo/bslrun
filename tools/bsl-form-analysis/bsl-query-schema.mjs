// СхемаЗапроса: the query text as the tree of the query builder's parser
// (web/query-builder-core.js: parseSdbl, formatSdbl — window.BslQueryBuilderCore;
// in node bsl-query-schema-node.mjs loads it). A library that builds a query text
// through a schema (ЗУП: ЗарплатаКадрыПериодическиеРегистры) is computed, not
// explored both ways at each property of a schema the analysis did not know.
//
// The schema keeps its tree (the model) in a slot of the journal: a branch that
// changes it changes a copy, and the join of two different trees is unknown.
// Its collections and items are views: { root (the schema), kind, path } that
// read the tree when used; an index past the end reads as Неопределено.
//
// env: { model(root), setModel(root, model), view(type, kind, path), str, num,
//   bool, undef, enumOf(text), fail(text), force(v), plain(v) }.

export function sdblCore() {
  return typeof globalThis !== 'undefined' && globalThis.BslQueryBuilderCore ? globalThis.BslQueryBuilderCore : null;
}

const QUERY = 'ЗапросВыбораСхемыЗапроса';
const DROP = 'ЗапросУничтоженияТаблицыСхемыЗапроса';
const EXPR = 'ВыражениеСхемыЗапроса';

// The tree of a text: { queries } or an error message.
export function qsParse(text) {
  const core = sdblCore();
  if (!core) return { error: 'нет разборщика запросов' };
  const t = String(text).trim();
  if (!t) return { model: { queries: [emptyQuery()] } };
  try {
    const ast = core.parseSdbl(t);
    return { model: { queries: ast.queries } };
  } catch (err) {
    return { error: String((err && err.message) || err) };
  }
}

export function qsText(model, queries = model.queries) {
  const core = sdblCore();
  return core ? core.formatSdbl({ queries: queries.map(namedFields) }) : null;
}

export const qsClone = (model) => JSON.parse(JSON.stringify(model));

function emptyQuery() { return { type: 'Select', fields: [], from: [] }; }

// An expression of a text: the parser's node, or the text itself when it does not parse.
function parseExpr(text) {
  const core = sdblCore();
  try { return core.parseSdbl('ВЫБРАТЬ ' + text).queries[0].fields[0].expression; } catch { return String(text); }
}
function parseCond(text) {
  const core = sdblCore();
  try { return core.parseSdbl('ВЫБРАТЬ 1 ГДЕ ' + text).queries[0].where; } catch { return String(text); }
}
export function sdblExprText(node) {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  const core = sdblCore();
  try { return core.formatExpression(node); } catch { return ''; }
}

const ops = (q) => (q && q.type === 'Select' ? [q, ...(q.unions || []).map((u) => u.statement)] : []);
const lastOp = (q) => { const o = ops(q); return o[o.length - 1]; };
const NULL_FIELD = () => ({ expression: { type: 'Literal', valueType: 'null', value: null, raw: 'NULL' } });

// A column holds a cell for every operator; NULL is a cell without a field: ВыбираемыеПоля does not count it.
// How fields find their columns was read in 1C 8.3.27.
const noField = (f) => !f || (f.expression && f.expression.type === 'Literal' && f.expression.valueType === 'null' && /^null$/i.test(f.expression.raw || 'NULL'));
const fieldsAt = (op) => op.fields.map((f, i) => (noField(f) ? -1 : i)).filter((i) => i >= 0);
// The name a field has without КАК; '' of an expression.
function ownFieldName(op, expression) {
  const e = expression || {};
  if (e.type === 'Identifier') return e.name;
  if (e.type === 'Parameter') return e.name.replace(/^&/, '');
  if (e.type !== 'CompoundIdentifier') return '';
  const sources = new Set(sourcesOf(op).map((s) => String(s.node.alias || '').toLowerCase()));
  return e.parts.slice(sources.has(e.parts[0].toLowerCase()) ? 1 : 0).join('');
}
function dropColumns(q, test) {
  const all = ops(q);
  for (let i = all[0].fields.length - 1; i >= 0; i--) if (test(i) && all.every((op) => noField(op.fields[i]))) all.forEach((op) => op.fields.splice(i, 1));
}
// Puts a field of the operator o into the column at (one past the end adds the columns before it), without at — into the
// column whose field of another operator has the same name, else into a new one. -> the column.
function putField(q, o, expression, at = null) {
  const all = ops(q), op = all[o], width = all[0].fields.length, name = ownFieldName(op, expression);
  let i = at;
  if (i == null || i < 0) {
    const same = name.toLowerCase();
    i = all.length > 1 ? op.fields.findIndex((f, c) => noField(f) && all.some((x) => !noField(x.fields[c]) && ownFieldName(x, x.fields[c].expression).toLowerCase() === same)) : -1;
    if (i < 0) i = width;
  }
  while (all[0].fields.length < i) all.forEach((x) => x.fields.push(NULL_FIELD()));
  if (i < width) {
    const was = op.fields[i], alias = o === 0 && (was.alias || name || ownFieldName(op, was.expression)) ? columnName(q, i) : undefined;
    op.fields[i] = { ...op.fields[i], expression, ...(alias ? { alias } : {}) };
    return i;
  }
  all.forEach((x, k) => x.fields.push(k === o ? { expression } : NULL_FIELD()));
  if (o > 0 && name) {
    const used = new Set(all[0].fields.map((_, c) => (c < i ? columnName(q, c).toLowerCase() : '')));
    let alias = name;
    for (let n = 1; used.has(alias.toLowerCase()); n++) alias = name + n;
    all[0].fields[i].alias = alias;
  }
  return i;
}
// A field named without its source takes the alias of the only one: Код -> Валюты.Код.
function qualified(env, op, expression) {
  const from = sourcesOf(op), alias = from.length === 1 && from[0].node.alias, s = alias && from[0].node.source;
  const known = s && s.type === 'Table' && env.fieldsOf ? env.fieldsOf(s.name) : null;
  if (!known) return expression;
  const has = new Set(known.map((f) => f.name.toLowerCase()));
  const walk = (e) => {
    if (Array.isArray(e)) return e.map(walk);
    if (!e || typeof e !== 'object' || e.type === 'Select' || e.type === 'Subquery') return e;
    if (e.type === 'Identifier') return has.has(String(e.name).toLowerCase()) && e.name.toLowerCase() !== alias.toLowerCase() ? { type: 'CompoundIdentifier', parts: [alias, e.name] } : e;
    if (e.type === 'CompoundIdentifier') return e.parts[0].toLowerCase() !== alias.toLowerCase() && has.has(e.parts[0].toLowerCase()) ? { ...e, parts: [alias, ...e.parts] } : e;
    return Object.fromEntries(Object.entries(e).map(([k, v]) => [k, walk(v)]));
  };
  return walk(expression);
}

// A column's name as 1C gives it: the alias, else the last part of a field's
// path, else ПолеN.
function columnName(q, i) {
  return (ops(q)[0] && fieldNames(ops(q)[0])[i]) || '';
}

// The names of the fields of an operator: the alias, else the path without its source (Т.Ссылка.Код
// is СсылкаКод), else ПолеN by the order of the fields without a name; a name taken gets a number.
function fieldNames(op) {
  const sources = new Set(sourcesOf(op).map((s) => String(s.node.alias || '').toLowerCase())), used = new Set();
  let unnamed = 0;
  return (op.fields || []).map((f) => {
    const e = f.expression && typeof f.expression === 'object' ? f.expression : {}, path = e.type === 'TableProjection' ? e.expression : e;
    let own = f.alias;
    if (!own && path && path.type === 'CompoundIdentifier') own = path.parts[path.parts.length - 1] === '*' ? '*' : path.parts.slice(sources.has(path.parts[0].toLowerCase()) ? 1 : 0).join('');
    if (!own && path && path.type === 'Identifier') own = path.name;
    // &Организация is named by the parameter (checked in 1C 8.3.27).
    if (!own && path && path.type === 'Parameter') own = path.name.replace(/^&/, '');
    if (own === '*') return '';
    if (!own) own = 'Поле' + (++unnamed);
    let name = own;
    for (let i = 1; used.has(name.toLowerCase()); i++) name = own + i;
    used.add(name.toLowerCase());
    return name;
  });
}

// ПолучитьТекстЗапроса() writes КАК at every field of the first operator, of the queries in ИЗ too
// (not of those in conditions); checked in 1C 8.3.27.
function namedFields(q) {
  if (!q || q.type !== 'Select') return q;
  const named = (x) => (x && x.source && x.source.type === 'Subquery' ? { ...x, source: { ...x.source, query: namedFields(x.source.query) } } : x);
  const op = (o, first) => {
    const names = first ? fieldNames(o) : [];
    const own = (f, i) => {
      const e = f.expression && f.expression.type === 'TableProjection' ? { ...f.expression, fields: f.expression.fields.map((x) => (x.alias ? x : { ...x, alias: fieldNames({ fields: [x] })[0] || undefined })) } : f.expression;
      return names[i] && !f.alias ? { ...f, expression: e, alias: names[i] } : f;
    };
    return { ...o, fields: (o.fields || []).map(own), ...(o.from ? { from: o.from.map((s) => ({ ...named(s), ...(s.joins ? { joins: s.joins.map(named) } : {}) })) } : {}) };
  };
  const out = op(q, true);
  if (q.unions) out.unions = q.unions.map((u) => ({ ...u, statement: op(u.statement, false) }));
  return out;
}

// The AND parts of a condition (Отбор).
function conjuncts(node) {
  if (!node) return [];
  if (typeof node === 'object' && node.type === 'BinaryOp' && /^(AND|И)$/i.test(node.operator)) return [...conjuncts(node.left), ...conjuncts(node.right)];
  return [node];
}
function conjoin(list) {
  return list.reduce((a, b) => (a ? { type: 'BinaryOp', operator: 'AND', left: a, right: b } : b), null) || undefined;
}

// The sources of an operator as 1C lists them: each table, a joined one too.
function sourcesOf(op) {
  const out = [];
  (op.from || []).forEach((f, i) => {
    out.push({ i, j: -1, node: f });
    (f.joins || []).forEach((jn, j) => out.push({ i, j, node: jn }));
  });
  return out;
}

const JOIN = { Left: 'ЛевоеВнешнее', Right: 'ПравоеВнешнее', Full: 'ПолноеВнешнее', Inner: 'Внутреннее' };
const JOIN_BACK = Object.fromEntries(Object.entries(JOIN).map(([k, v]) => [v.toLowerCase(), k]));

// What a view stands for in the current tree, or null when it is gone.
// The query a view stands in: its number in the package, or '0/1/2' — the nested query of source 2 of operator 1 of query 0.
function queryAt(model, q) {
  if (typeof q === 'number') return model.queries[q];
  const [first, ...rest] = String(q).split('/').map(Number);
  let at = model.queries[first];
  for (let i = 0; at && i < rest.length; i += 2) { const op = ops(at)[rest[i]], s = op && sourcesOf(op)[rest[i + 1]], src = s && s.node.source; at = src && src.type === 'Subquery' ? src.query : null; }
  return at || null;
}

function resolve(model, kind, p) {
  const q = queryAt(model, p.q);
  switch (kind) {
    case 'schema': case 'package': return model;
    case 'query': case 'operators': case 'columns': case 'order': return q || null;
    case 'operator': case 'fields': case 'sources': case 'filter': case 'group': return ops(q)[p.o] || null;
    case 'source': case 'table': case 'available': case 'availableField': case 'joins': { const op = ops(q)[p.o]; return op ? sourcesOf(op)[p.s] || null : null; }
    case 'join': { const op = ops(q)[p.o]; const s = op && sourcesOf(op)[p.s]; return s && s.j < 0 && s.node.joins && s.node.joins[p.j] ? s.node.joins[p.j] : null; }
    case 'column': case 'columnFields': return q && p.c < ops(q)[0].fields.length ? q : null;
    case 'orderItem': { const o = lastOp(q); return o && o.orderBy && o.orderBy[p.i] ? o.orderBy[p.i] : null; }
    case 'drop': return q && q.type === 'DropTable' ? q : null;
    case 'expr': return exprAt(model, p) === undefined ? null : {};
    default: return null;
  }
}

// The value of an expression of the tree: a ВыражениеСхемыЗапроса that reads as its text.
function exprView(env, root, path) {
  return env.view(EXPR, 'expr', path, root);
}
function exprAt(model, path) {
  const q = queryAt(model, path.q);
  const op = ops(q)[path.o];
  switch (path.at) {
    case 'field': return op && op.fields[path.i] ? op.fields[path.i].expression : undefined;
    case 'filter': return op ? conjuncts(op.where)[path.i] : undefined;
    case 'group': return op && op.groupBy ? op.groupBy[path.i] : undefined;
    case 'join': { const s = op && sourcesOf(op)[path.s]; const jn = s && s.node.joins && s.node.joins[path.j]; return jn ? jn.on : undefined; }
    case 'order': { const o = lastOp(q); return o && o.orderBy && o.orderBy[path.i] ? o.orderBy[path.i].expression : undefined; }
    default: return undefined;
  }
}
export function qsExprText(env, rec) {
  const model = env.model(rec.qs.root);
  if (!model) return null;
  const e = exprAt(model, rec.qs.path);
  return e === undefined ? null : sdblExprText(e);
}

const count = (env, n) => env.num(n);
const intArg = (env, v) => { const x = env.force(v); return x && x.k === 'num' ? Math.trunc(x.v) : null; };
const strArg = (env, v) => { const x = env.force(v); return x && x.k === 'str' ? x.v : null; };
// The text of a ВыражениеСхемыЗапроса.
const fieldText = (env, v) => { const x = env.force(v); return x && x.k === 'rec' && x.qs && x.qs.kind === 'expr' ? qsExprText(env, x) : null; };
// A position given as a number or as an item of the collection (Удалить(Поле)).
function position(env, v, key) {
  const x = env.force(v);
  if (x && x.k === 'num') return Math.trunc(x.v);
  if (x && x.k === 'rec' && x.qs) return x.qs.path[key];
  return null;
}

// The fields of the table a source stands for: [{ name, part }]; null when they are not known.
function availableOf(env, node) {
  const s = node && node.node && node.node.source;
  if (s && s.type === 'Subquery') return ops(s.query)[0].fields.map((_, i) => ({ name: columnName(s.query, i) }));
  return s && s.type === 'Table' && env.fieldsOf ? env.fieldsOf(s.name) : null;
}

// The views of a collection's items (Для Каждого, [i]).
export function qsItems(env, rec) {
  const { root, kind, path } = rec.qs;
  const model = env.model(root);
  if (!model) return null;
  const node = resolve(model, kind, path);
  if (!node) return null;
  const n = (len, make) => Array.from({ length: len }, (_, i) => make(i));
  switch (kind) {
    case 'package': return n(model.queries.length, (i) => queryView(env, root, model, i));
    case 'operators': return n(ops(node).length, (i) => env.view('ОператорВыбораСхемыЗапроса', 'operator', { ...path, o: i }, root));
    case 'fields': { const at = fieldsAt(node); return n(at.length, (i) => exprView(env, root, { ...path, at: 'field', i: at[i] })); }
    case 'filter': return n(conjuncts(node.where).length, (i) => exprView(env, root, { ...path, at: 'filter', i }));
    case 'group': return n((node.groupBy || []).length, (i) => exprView(env, root, { ...path, at: 'group', i }));
    case 'sources': return n(sourcesOf(node).length, (i) => env.view('ИсточникСхемыЗапроса', 'source', { ...path, s: i }, root));
    case 'available': { const all = availableOf(env, node); return all && n(all.length, (i) => env.view(all[i].part ? 'ДоступнаяВложеннаяТаблицаСхемыЗапроса' : 'ДоступноеПолеСхемыЗапроса', 'availableField', { ...path, f: all[i].name }, root)); }
    case 'joins': return n(node.j < 0 ? (node.node.joins || []).length : 0, (i) => env.view('СоединениеИсточникаСхемыЗапроса', 'join', { ...path, j: i }, root));
    case 'columns': return n(ops(node)[0].fields.length, (i) => env.view('КолонкаСхемыЗапроса', 'column', { ...path, c: i }, root));
    case 'columnFields': return n(ops(node).length, (i) => noField(ops(node)[i].fields[path.c]) ? env.undef : exprView(env, root, { q: path.q, o: i, at: 'field', i: path.c }));
    case 'order': return n((lastOp(node).orderBy || []).length, (i) => env.view('ВыражениеПорядкаСхемыЗапроса', 'orderItem', { ...path, i }, root));
    default: return null;
  }
}

function queryView(env, root, model, i) {
  const q = model.queries[i];
  return env.view(q && q.type === 'DropTable' ? DROP : QUERY, q && q.type === 'DropTable' ? 'drop' : 'query', { q: i }, root);
}

// A change of the tree: a copy changed and put back (undefined: no such item).
function change(env, root, fn) {
  const model = env.model(root);
  if (!model) return undefined;
  const copy = qsClone(model);
  const r = fn(copy);
  if (r === undefined) return undefined;
  env.setModel(root, copy);
  return r;
}

// A property: a value, or undefined (not one the schema has).
export function qsMember(env, rec, l) {
  const { root, kind, path } = rec.qs;
  const model = env.model(root);
  if (!model) return null;
  const node = resolve(model, kind, path);
  if (node === null && kind !== 'schema') return null;
  switch (kind) {
    case 'schema':
      if (l === 'пакетзапросов' || l === 'querybatch') return env.view('ПакетЗапросовСхемыЗапроса', 'package', {}, root);
      return undefined;
    case 'query':
      if (l === 'операторы' || l === 'operators') return env.view('ОператорыСхемыЗапроса', 'operators', path, root);
      if (l === 'колонки' || l === 'columns') return env.view('КолонкиСхемыЗапроса', 'columns', path, root);
      if (l === 'порядок' || l === 'order') return env.view('ПорядокСхемыЗапроса', 'order', path, root);
      if (l === 'таблицадляпомещения' || l === 'placementtable') return env.str(node.into || '');
      if (l === 'выбиратьразрешенные' || l === 'selectallowed') return env.bool(!!node.allowed);
      if (l === 'автопорядок' || l === 'autoorder') return env.bool(!!node.autoOrder);
      return undefined;
    case 'drop':
      if (l === 'имятаблицы' || l === 'tablename') return env.str(queryAt(model, path.q).tableName || '');
      return undefined;
    case 'operator':
      if (l === 'выбираемыеполя' || l === 'selectedfields') return env.view('ВыбираемыеПоляСхемыЗапроса', 'fields', path, root);
      if (l === 'источники' || l === 'sources') return env.view('ИсточникиСхемыЗапроса', 'sources', path, root);
      if (l === 'отбор' || l === 'filter') return env.view('ОтборСхемыЗапроса', 'filter', path, root);
      if (l === 'группировка' || l === 'group') return env.view('ГруппировкаСхемыЗапроса', 'group', path, root);
      if (l === 'выбиратьразличные' || l === 'selectdistinct') return env.bool(!!node.distinct);
      if (l === 'выбиратьразрешенные' || l === 'selectallowed') return env.bool(!!node.allowed);
      if (l === 'количествополучаемыхзаписей' || l === 'retrievedrecordscount') return node.top == null ? env.undef : typeof node.top === 'number' ? env.num(node.top) : env.str(String(node.top));
      if (l === 'типобъединения' || l === 'uniontype') {
        const u = path.o > 0 ? (queryAt(model, path.q).unions || [])[path.o - 1] : null;
        return env.enumOf('ТипОбъединенияСхемыЗапроса.' + (u && u.unionType === 'Union' ? 'Объединить' : 'ОбъединитьВсе'));
      }
      return undefined;
    case 'source':
      if (l === 'источник' || l === 'source') return env.view(node.node.source && node.node.source.type === 'Subquery' ? 'ВложенныйЗапросСхемыЗапроса' : 'ТаблицаСхемыЗапроса', 'table', path, root);
      if (l === 'соединения' || l === 'joins') return env.view('СоединенияИсточникаСхемыЗапроса', 'joins', path, root);
      return undefined;
    case 'table':
      if ((l === 'запрос' || l === 'query') && node.node.source && node.node.source.type === 'Subquery') return env.view(QUERY, 'query', { q: path.q + '/' + path.o + '/' + path.s }, root);
      if (l === 'имятаблицы' || l === 'tablename') return env.str(node.node.source && node.node.source.type === 'Table' ? node.node.source.name : '');
      if (l === 'псевдоним' || l === 'alias') return env.str(node.node.alias || '');
      if (l === 'доступныеполя' || l === 'availablefields') return env.view('ДоступныеПоляСхемыЗапроса', 'available', path, root);
      return undefined;
    case 'availableField': {
      const f = availableOf(env, node)?.find((x) => x.name === path.f);
      if (l === 'имя' || l === 'name') return env.str(path.f);
      if ((l === 'поля' || l === 'fields') && f && f.part) return { k: 'array', items: f.part.attributes.map((a) => env.view('ДоступноеПолеСхемыЗапроса', 'availableField', { ...path, f: a.name }, root)), conds: f.part.attributes.map(() => null) };
      return undefined;
    }
    case 'join': {
      if (l === 'типсоединения' || l === 'jointype') return env.enumOf('ТипСоединенияСхемыЗапроса.' + (JOIN[node.joinType] || 'Внутреннее'));
      if (l === 'условие' || l === 'condition') return exprView(env, root, { ...path, at: 'join' });
      if (l === 'источник' || l === 'source') {
        const op = ops(queryAt(model, path.q))[path.o];
        const at = sourcesOf(op).findIndex((x) => x.node === node);
        return at < 0 ? env.undef : env.view('ИсточникСхемыЗапроса', 'source', { q: path.q, o: path.o, s: at }, root);
      }
      return undefined;
    }
    case 'column':
      if (l === 'псевдоним' || l === 'alias') return env.str(columnName(node, path.c));
      if (l === 'поля' || l === 'fields') return env.view('ПоляКолонкиСхемыЗапроса', 'columnFields', path, root);
      return undefined;
    case 'orderItem':
      if (l === 'направление' || l === 'direction') return env.enumOf('НаправлениеПорядкаСхемыЗапроса.' + (node.direction === 'Desc' ? 'Убывание' : 'Возрастание'));
      if (l === 'элемент' || l === 'item') {
        const q = queryAt(model, path.q);
        const e = node.expression;
        const name = e && typeof e === 'object' && e.type === 'Identifier' ? e.name.toLowerCase() : null;
        const c = name ? ops(q)[0].fields.findIndex((_, i) => columnName(q, i).toLowerCase() === name) : -1;
        return c >= 0 ? env.view('КолонкаСхемыЗапроса', 'column', { q: path.q, c }, root) : exprView(env, root, { q: path.q, o: ops(q).length - 1, at: 'order', i: path.i });
      }
      return undefined;
    default:
      return undefined;
  }
}

// An assignment to a property: true when the schema took it.
export function qsSet(env, rec, l, value) {
  const { root, kind, path } = rec.qs;
  const v = env.force(value);
  const text = v && v.k === 'str' ? v.v : null;
  const flag = v && v.k === 'bool' ? v.v : null;
  const r = change(env, root, (m) => {
    const node = resolve(m, kind, path);
    if (!node) return undefined;
    switch (kind) {
      case 'query':
        if ((l === 'таблицадляпомещения' || l === 'placementtable') && text != null) { if (text) node.into = text; else delete node.into; return true; }
        if ((l === 'выбиратьразрешенные' || l === 'selectallowed') && flag != null) { node.allowed = flag; return true; }
        return undefined;
      case 'drop':
        if ((l === 'имятаблицы' || l === 'tablename') && text != null) { queryAt(m, path.q).tableName = text; return true; }
        return undefined;
      case 'operator':
        if ((l === 'выбиратьразличные' || l === 'selectdistinct') && flag != null) { node.distinct = flag; return true; }
        if ((l === 'выбиратьразрешенные' || l === 'selectallowed') && flag != null) { node.allowed = flag; return true; }
        if (l === 'количествополучаемыхзаписей' || l === 'retrievedrecordscount') {
          if (v && v.k === 'num') node.top = v.v; else if (v && v.k === 'undef') delete node.top; else return undefined;
          return true;
        }
        if ((l === 'типобъединения' || l === 'uniontype') && path.o > 0 && v && v.k === 'enum') {
          queryAt(m, path.q).unions[path.o - 1].unionType = /ОбъединитьВсе$|UnionAll$/i.test(v.text) ? 'UnionAll' : 'Union';
          return true;
        }
        return undefined;
      case 'table':
        if ((l === 'псевдоним' || l === 'alias') && text != null) { node.node.alias = text; return true; }
        if ((l === 'имятаблицы' || l === 'tablename') && text != null) { node.node.source = { type: 'Table', name: text }; return true; }
        return undefined;
      case 'join':
        if ((l === 'условие' || l === 'condition') && text != null) { node.on = parseCond(text); return true; }
        if ((l === 'типсоединения' || l === 'jointype') && v && v.k === 'enum') {
          const t = JOIN_BACK[v.text.split('.').pop().toLowerCase()];
          if (!t) return undefined;
          node.joinType = t;
          return true;
        }
        return undefined;
      case 'column':
        if ((l === 'псевдоним' || l === 'alias') && text != null) { ops(node).forEach((op, i) => { const f = op.fields[path.c]; if (f && (!i || f.alias)) f.alias = text; }); return true; }
        return undefined;
      case 'orderItem':
        if ((l === 'направление' || l === 'direction') && v && v.k === 'enum') { node.direction = /Убывание$|Descending$/i.test(v.text) ? 'Desc' : 'Asc'; return true; }
        return undefined;
      default:
        return undefined;
    }
  });
  return r === true;
}

// A method: a value; null — the result is not known; undefined — not one of the schema's.
export function qsMethod(env, rec, l, args) {
  const { root, kind, path } = rec.qs;
  const model = env.model(root);
  if (!model) return null;
  const node = kind === 'schema' ? model : resolve(model, kind, path);
  if (!node) return null;
  const items = () => qsItems(env, rec) || [];
  const getAt = (i) => { const all = items(); return i != null && i >= 0 && i < all.length ? all[i] : null; };
  // Common to the collections.
  if (l === 'количество' || l === 'count') { const all = qsItems(env, rec); return all ? count(env, all.length) : undefined; }
  if ((l === 'получить' || l === 'get') && qsItems(env, rec)) {
    const it = getAt(intArg(env, args[0]));
    if (!it) env.fail('Индекс находится за границами диапазона');
    return it;
  }
  if ((l === 'индекс' || l === 'indexof') && qsItems(env, rec)) {
    const x = env.force(args[0]);
    if (!x || x.k !== 'rec' || !x.qs) return env.num(-1);
    const all = items();
    const at = all.findIndex((it) => JSON.stringify(it.qs.path) === JSON.stringify(x.qs.path) && it.qs.kind === x.qs.kind);
    return env.num(at);
  }
  switch (kind) {
    case 'schema': {
      if (l === 'установитьтекстзапроса' || l === 'setquerytext') {
        const t = strArg(env, args[0]);
        if (t == null) { env.setModel(root, null); return env.undef; }
        const p = qsParse(t);
        if (p.error) { env.setModel(root, null); return null; }
        env.setModel(root, p.model);
        return env.undef;
      }
      if (l === 'получитьтекстзапроса' || l === 'getquerytext') { const t = qsText(model); return t == null ? null : env.str(t); }
      return undefined;
    }
    case 'query': {
      if (l === 'получитьтекстзапроса' || l === 'getquerytext') { const t = qsText(model, [node]); return t == null ? null : env.str(t); }
      if (l === 'установитьтекстзапроса' || l === 'setquerytext') {
        const t = strArg(env, args[0]);
        const p = t == null ? { error: 'text' } : qsParse(t);
        if (p.error) return null;
        return change(env, root, (m) => { m.queries[path.q] = p.model.queries[0]; return env.undef; }) ?? null;
      }
      return undefined;
    }
    case 'package': {
      if (l === 'добавить' || l === 'add' || l === 'вставить' || l === 'insert') {
        const insert = l === 'вставить' || l === 'insert';
        const at = insert ? intArg(env, args[0]) : null;
        const t = env.force(insert ? args[1] : args[0]);
        const drop = t && t.k === 'type' && /уничтожения|droptable/i.test(t.name);
        return change(env, root, (m) => {
          const q = drop ? { type: 'DropTable', tableName: '' } : emptyQuery();
          const i = at != null ? Math.max(0, Math.min(at, m.queries.length)) : m.queries.length;
          m.queries.splice(i, 0, q);
          return queryView(env, root, m, i);
        }) ?? null;
      }
      if (l === 'удалить' || l === 'delete') {
        const i = position(env, args[0], 'q');
        return change(env, root, (m) => { if (i == null || i < 0 || i >= m.queries.length) return undefined; m.queries.splice(i, 1); return env.undef; }) ?? null;
      }
      if (l === 'очистить' || l === 'clear') return change(env, root, (m) => { m.queries = []; return env.undef; }) ?? null;
      return undefined;
    }
    case 'operators': {
      if (l === 'добавить' || l === 'add') {
        const from = env.force(args[0]);
        if (from && from.k !== 'undef' && !(from.k === 'rec' && from.qs && from.qs.kind === 'operator')) return null;
        const given = from && from.qs ? env.model(from.qs.root) : null, taken = given ? resolve(given, 'operator', from.qs.path) : null;
        if (from && from.qs && !taken) return null;
        return change(env, root, (m) => {
          const q = queryAt(m, path.q);
          const width = ops(q)[0].fields.length;
          (q.unions ||= []).push({ unionType: 'UnionAll', statement: { type: 'Select', fields: Array.from({ length: width }, NULL_FIELD), from: [] } });
          if (taken) {
            // A copy of an operator: its sources and conditions, each field in the column of its name.
            const own = lastOp(q), { fields, unions, into, orderBy, indexBy, totals, top, ...rest } = qsClone(taken);
            Object.assign(own, rest, { fields: own.fields });
            for (const f of fields) if (!noField(f)) putField(q, ops(q).length - 1, f.expression);
          }
          return env.view('ОператорВыбораСхемыЗапроса', 'operator', { q: path.q, o: ops(q).length - 1 }, root);
        }) ?? null;
      }
      if (l === 'удалить' || l === 'delete') {
        const o = position(env, args[0], 'o');
        return change(env, root, (m) => {
          const q = queryAt(m, path.q);
          if (o == null || o < 1 || o > (q.unions || []).length) return undefined;
          q.unions.splice(o - 1, 1);
          dropColumns(q, () => true);
          return env.undef;
        }) ?? null;
      }
      return undefined;
    }
    case 'fields': {
      if (l === 'добавить' || l === 'add') {
        const t = strArg(env, args[0]);
        if (t == null) return null;
        const at = args[1] != null ? intArg(env, args[1]) : null;
        return change(env, root, (m) => {
          const q = queryAt(m, path.q);
          const i = putField(q, path.o, qualified(env, ops(q)[path.o], parseExpr(t)), at);
          return exprView(env, root, { ...path, at: 'field', i });
        }) ?? null;
      }
      if (l === 'установить' || l === 'set') {
        const k = intArg(env, args[0]), i = k == null ? null : fieldsAt(node)[k];
        const t = strArg(env, args[1]) ?? fieldText(env, args[1]);
        if (t == null) return null;
        return change(env, root, (m) => { const op = ops(queryAt(m, path.q))[path.o]; if (i == null || !op.fields[i]) return undefined; op.fields[i].expression = parseExpr(t); return env.undef; }) ?? null;
      }
      if (l === 'удалить' || l === 'delete') {
        const x = env.force(args[0]), i = x && x.k === 'num' ? fieldsAt(node)[Math.trunc(x.v)] : position(env, args[0], 'i');
        return change(env, root, (m) => {
          const q = queryAt(m, path.q), all = ops(q);
          if (i == null || !all[path.o].fields[i]) return undefined;
          all[path.o].fields[i] = { ...NULL_FIELD(), ...(path.o === 0 ? { alias: columnName(q, i) } : {}) };
          dropColumns(q, (c) => c === i);
          return env.undef;
        }) ?? null;
      }
      if (l === 'очистить' || l === 'clear') {
        return change(env, root, (m) => {
          const q = queryAt(m, path.q), op = ops(q)[path.o], had = new Set(fieldsAt(op));
          for (const i of had) op.fields[i] = { ...NULL_FIELD(), ...(path.o === 0 ? { alias: columnName(q, i) } : {}) };
          dropColumns(q, (c) => had.has(c));
          return env.undef;
        }) ?? null;
      }
      if (l === 'найти' || l === 'find') {
        const t = strArg(env, args[0]);
        if (t == null) return null;
        const want = sdblExprText(parseExpr(t)).toLowerCase();
        const i = node.fields.findIndex((f) => sdblExprText(f.expression).toLowerCase() === want);
        return i < 0 ? env.undef : exprView(env, root, { ...path, at: 'field', i });
      }
      return undefined;
    }
    case 'filter': case 'group': {
      if (l === 'добавить' || l === 'add') {
        const t = strArg(env, args[0]);
        if (t == null) return null;
        return change(env, root, (m) => {
          const op = ops(queryAt(m, path.q))[path.o];
          if (kind === 'filter') { const all = conjuncts(op.where); all.push(parseCond(t)); op.where = conjoin(all); return exprView(env, root, { ...path, at: 'filter', i: all.length - 1 }); }
          (op.groupBy ||= []).push(parseExpr(t));
          return exprView(env, root, { ...path, at: 'group', i: op.groupBy.length - 1 });
        }) ?? null;
      }
      if (l === 'удалить' || l === 'delete') {
        const i = position(env, args[0], 'i');
        return change(env, root, (m) => {
          const op = ops(queryAt(m, path.q))[path.o];
          if (kind === 'filter') { const all = conjuncts(op.where); if (i == null || !all[i]) return undefined; all.splice(i, 1); op.where = conjoin(all); if (!op.where) delete op.where; return env.undef; }
          if (i == null || !op.groupBy || !op.groupBy[i]) return undefined;
          op.groupBy.splice(i, 1);
          return env.undef;
        }) ?? null;
      }
      if (l === 'очистить' || l === 'clear') return change(env, root, (m) => { const op = ops(queryAt(m, path.q))[path.o]; if (kind === 'filter') delete op.where; else delete op.groupBy; return env.undef; }) ?? null;
      return undefined;
    }
    case 'available': {
      // A field said to be there: the schema takes any here.
      if (l === 'добавить' || l === 'add') return env.undef;
      if (l !== 'найти' && l !== 'find') return undefined;
      const name = strArg(env, args[0]), all = availableOf(env, node);
      if (name == null || !all || name.includes('.')) return null;
      const f = all.find((x) => x.name.toLowerCase() === name.toLowerCase());
      return f ? env.view(f.part ? 'ДоступнаяВложеннаяТаблицаСхемыЗапроса' : 'ДоступноеПолеСхемыЗапроса', 'availableField', { ...path, f: f.name }, root) : env.undef;
    }
    case 'sources': {
      if (l === 'добавить' || l === 'add') {
        const a = env.force(args[0]);
        const name = a && a.k === 'str' ? a.v : null;
        const alias = strArg(env, args[1]);
        if (name == null) return null;
        return change(env, root, (m) => {
          const op = ops(queryAt(m, path.q))[path.o];
          (op.from ||= []).push({ source: { type: 'Table', name }, alias: alias || name.split('.').pop() });
          return env.view('ИсточникСхемыЗапроса', 'source', { ...path, s: sourcesOf(op).length - 1 }, root);
        }) ?? null;
      }
      if (l === 'найти' || l === 'find') {
        const alias = strArg(env, args[0]);
        if (alias == null) return null;
        const i = sourcesOf(node).findIndex((x) => String(x.node.alias || '').toLowerCase() === alias.toLowerCase());
        return i < 0 ? env.undef : env.view('ИсточникСхемыЗапроса', 'source', { ...path, s: i }, root);
      }
      // By the name of the table, not the alias.
      if (l === 'найтипоимени' || l === 'findbyname') {
        const name = strArg(env, args[0]);
        if (name == null) return null;
        const i = sourcesOf(node).findIndex((x) => String((x.node.source && x.node.source.name) || '').toLowerCase() === name.toLowerCase());
        return i < 0 ? env.undef : env.view('ИсточникСхемыЗапроса', 'source', { ...path, s: i }, root);
      }
      if (l === 'удалить' || l === 'delete') {
        const i = position(env, args[0], 's');
        return change(env, root, (m) => {
          const op = ops(queryAt(m, path.q))[path.o];
          const s = sourcesOf(op)[i];
          if (!s) return undefined;
          if (s.j < 0) op.from.splice(s.i, 1); else op.from[s.i].joins.splice(s.j, 1);
          return env.undef;
        }) ?? null;
      }
      return undefined;
    }
    case 'joins': {
      // Соединения.Добавить(Источник | Псевдоним, Условие[, ТипСоединения]): the other
      // source of the operator joins this one.
      if (l === 'добавить' || l === 'add') {
        const other = env.force(args[0]);
        const cond = strArg(env, args[1]);
        const t = args[2] ? env.force(args[2]) : null;
        return change(env, root, (m) => {
          const op = ops(queryAt(m, path.q))[path.o];
          const all = sourcesOf(op);
          const here = all[path.s];
          if (!here || here.j >= 0) return undefined;
          const at = other && other.k === 'rec' && other.qs ? other.qs.path.s : other && other.k === 'str' ? all.findIndex((x) => String(x.node.alias || '').toLowerCase() === other.v.toLowerCase()) : -1;
          const that = all[at];
          if (!that || that === here || that.j >= 0 || (that.node.joins || []).length) return undefined;
          const joinType = t && t.k === 'enum' ? JOIN_BACK[t.text.split('.').pop().toLowerCase()] || 'Left' : 'Left';
          (here.node.joins ||= []).push({ joinType, source: that.node.source, alias: that.node.alias, on: cond != null ? parseCond(cond) : { type: 'Literal', valueType: 'boolean', value: true, raw: 'ИСТИНА' } });
          op.from.splice(that.i, 1);
          const now = sourcesOf(op).findIndex((x) => x.node === here.node);
          return env.view('СоединениеИсточникаСхемыЗапроса', 'join', { q: path.q, o: path.o, s: now, j: here.node.joins.length - 1 }, root);
        }) ?? null;
      }
      return undefined;
    }
    case 'columnFields': {
      if (l !== 'установить' && l !== 'set') return undefined;
      const o = intArg(env, args[0]), t = strArg(env, args[1]) ?? fieldText(env, args[1]);
      if (o == null || t == null) return null;
      return change(env, root, (m) => { const q = queryAt(m, path.q); if (!ops(q)[o]) return undefined; putField(q, o, parseExpr(t), path.c); return env.undef; }) ?? null;
    }
    case 'columns': {
      if (l === 'найти' || l === 'find') {
        // The column of a selected field, or one by its name.
        const field = env.force(args[0]);
        if (field && field.k === 'rec' && field.qs && field.qs.path.at === 'field') return env.view('КолонкаСхемыЗапроса', 'column', { ...path, c: field.qs.path.i }, root);
        const alias = strArg(env, args[0]);
        if (alias == null) return null;
        const c = ops(node)[0].fields.findIndex((_, i) => columnName(node, i).toLowerCase() === alias.toLowerCase());
        return c < 0 ? env.undef : env.view('КолонкаСхемыЗапроса', 'column', { ...path, c }, root);
      }
      if (l === 'удалить' || l === 'delete') {
        const c = position(env, args[0], 'c');
        return change(env, root, (m) => { const all = ops(queryAt(m, path.q)); if (c == null || !all[0].fields[c]) return undefined; all.forEach((op) => op.fields.splice(c, 1)); return env.undef; }) ?? null;
      }
      return undefined;
    }
    case 'order': {
      if (l === 'добавить' || l === 'add') {
        const a = env.force(args[0]);
        const dir = args[1] ? env.force(args[1]) : null;
        let expr = null;
        if (a && a.k === 'rec' && a.qs && a.qs.kind === 'column') expr = { type: 'Identifier', name: columnName(queryAt(model, path.q), a.qs.path.c) };
        else if (a && a.k === 'str') expr = parseExpr(a.v);
        if (!expr) return null;
        return change(env, root, (m) => {
          const o = lastOp(queryAt(m, path.q));
          (o.orderBy ||= []).push({ expression: expr, direction: dir && dir.k === 'enum' && /Убывание$/i.test(dir.text) ? 'Desc' : 'Asc' });
          return env.view('ВыражениеПорядкаСхемыЗапроса', 'orderItem', { ...path, i: o.orderBy.length - 1 }, root);
        }) ?? null;
      }
      if (l === 'удалить' || l === 'delete') {
        const i = position(env, args[0], 'i');
        return change(env, root, (m) => { const o = lastOp(queryAt(m, path.q)); if (i == null || !o.orderBy || !o.orderBy[i]) return undefined; o.orderBy.splice(i, 1); return env.undef; }) ?? null;
      }
      if (l === 'очистить' || l === 'clear') return change(env, root, (m) => { delete lastOp(queryAt(m, path.q)).orderBy; return env.undef; }) ?? null;
      return undefined;
    }
    case 'expr': {
      if (l === 'содержитагрегатнуюфункцию' || l === 'containsaggregatefunction') {
        const e = exprAt(model, path);
        const core = sdblCore();
        return e === undefined || !core ? null : env.bool(typeof e === 'object' && !!core.isAggregateExpression(e));
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

// A new schema's tree: one empty query, as 1C makes it.
export const qsNew = () => ({ queries: [emptyQuery()] });
