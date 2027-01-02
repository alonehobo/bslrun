// ПостроительЗапроса and ПостроительОтчета: the fields a text lets be chosen ({ВЫБРАТЬ …}, {ГДЕ …}, {УПОРЯДОЧИТЬ ПО …},
// {ИТОГИ ПО …}, the parameters of virtual tables), the settings over them, the query they make and its report in a
// spreadsheet document. As 1C 8.5.4 makes them, see bsl-query-builder.1c.json.
//
// The state of a builder: text, source — what it reads; filled — ЗаполнитьНастройки was called; its collections are
// records of their own with a slot «list». What a text lets be chosen is worked out once for the text.
import { hostRec, hostRaw, hRaw, hSet, hStr, hOk } from './bsl-host.mjs';
import { itList, itIsEnum } from './bsl-items.mjs';
import { qsParse, qsText, qsClone, sdblCore } from './bsl-query-schema.mjs';
import { newTabDoc, tabIs } from './bsl-tabdoc.mjs';

const qbLow = (x) => String(x).toLowerCase();
const qbWrong = (h, n) => h.fail(`Несоответствие типов (параметр номер '${n}')`, h.hostNode);
const qbBad = (h, n) => h.fail(`Недопустимое значение параметра (параметр номер '${n}')`, h.hostNode);
const qbEnum = (text) => ({ k: 'enum', text });
const qbKind = (x) => (x && x.k === 'enum' ? qbLow(x.text.replace(/^.*\./, '')) : '');
const qbOn = (x) => !!x && x.k === 'bool' && x.v;

// ---------- what a text lets be chosen ----------
const qbStatements = (q) => (q.type === 'Select' ? [q, ...(q.unions || []).map((u) => u.statement)] : []);
// The statement that holds the order and the totals: the last one of a union.
const qbTail = (q) => { const list = qbStatements(q); return list[list.length - 1]; };
/** Every statement of a package in the order of its text: { s, query, top, part }. */
function qbAll(model) {
  const out = [];
  const inside = (node, query) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach((x) => inside(x, query)); return; }
    if (node.type === 'Select') { qbStatements(node).forEach((s, part) => { out.push({ s, query, top: false, part }); own(s, query); }); return; }
    for (const x of Object.values(node)) if (x && typeof x === 'object') inside(x, query);
  };
  const own = (s, query) => { for (const [k, x] of Object.entries(s)) if (k !== 'unions' && k !== 'extensions') inside(x, query); };
  model.queries.forEach((q, query) => qbStatements(q).forEach((s, part) => { out.push({ s, query, top: true, part }); own(s, query); }));
  return out;
}
// The tables of a statement, those of its joins too.
function qbTables(s) {
  const out = [], go = (x) => { out.push(x); if (x.source && x.source.type === 'JoinedTable') x.source.clauses.forEach(go); (x.joins || []).forEach(go); };
  (s.from || []).forEach(go);
  return out;
}
// «a, b.* КАК c» cut at the commas outside brackets and strings.
function qbCut(text) {
  const out = []; let deep = 0, from = 0, quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    if (quoted) continue;
    if (c === '(') deep++; else if (c === ')') deep--; else if (c === ',' && !deep) { out.push(text.slice(from, i)); from = i + 1; }
  }
  return [...out, text.slice(from)].map((x) => x.trim()).filter(Boolean);
}
const QB_WORDS = [[/^(выбрать|select)\s+/i, 'pick'], [/^(где|where)\s+/i, 'where'], [/^(упорядочить\s+по|order\s+by)\s+/i, 'order'], [/^(итоги\s+по|totals\s+by)\s+/i, 'totals']];
function qbItems(raw) {
  const body = raw.trim().replace(/^\{/, '').replace(/\}$/, '').trim(), word = QB_WORDS.find(([re]) => re.test(body));
  const list = qbCut(word ? body.replace(word[0], '') : body).map((t) => {
    const m = /^([\s\S]*?)(?:\s+(?:КАК|AS)\s+([\p{L}_][\p{L}\d_]*))?$/iu.exec(t), e = m[1].trim(), star = /\.\*$/.test(e);
    return { text: star ? e.slice(0, -2) : e, star, name: m[2] || null };
  });
  return { role: word ? word[1] : 'param', list };
}
function qbExpr(text) { try { return sdblCore().parseSdbl('ВЫБРАТЬ ' + text).queries[0].fields[0].expression; } catch { return { type: 'RawExpression', raw: text }; } }
const qbParts = (e) => (!e ? null : e.type === 'CompoundIdentifier' ? e.parts : e.type === 'Identifier' ? [e.name] : null);
const qbSame = (a, b) => qbLow(JSON.stringify(a)) === qbLow(JSON.stringify(b));
const qbText = (e) => (!e ? '' : e.type === 'RawExpression' ? e.raw : sdblCore().formatSchemaExpression(e, false));
// The name of an expression without КАК: the parts after the table.
function qbNameOf(e, s) {
  const parts = qbParts(e);
  if (!parts) return e && e.type === 'Parameter' ? e.name : '';
  const tables = new Set(qbTables(s).map((t) => qbLow(t.alias || '')));
  return parts.slice(parts.length > 1 && tables.has(qbLow(parts[0])) ? 1 : 0).join('');
}
// The places of a virtual table's parameters: the condition and the dates.
const QB_VIRTUAL = [[/\.(СрезПоследних|СрезПервых|SliceLast|SliceFirst)$/i, 1, ['Период']], [/\.(Остатки|Balance)$/i, 1, ['Период']], [/\.(Обороты|Turnovers)$/i, 3, []], [/\.(ОстаткиИОбороты|BalanceAndTurnovers)$/i, 4, []]];

const QB_MARKS = [[/^(выбрать|select|где|where)(?![\p{L}\d_])/iu, null], [/^(упорядочить|order|итоги|totals)(\s+)(?!(?:по|by)(?![\p{L}\d_]))/iu, 'Ожидается выражение "ПО"'], [/^(упорядочить|order|итоги|totals)\s/iu, null], [/^/, 'Синтаксическая ошибка']];
/** What 1C says of a part {…} it does not know; null — nothing. */
function qbMarkError(text, raw, from) {
  const inside = /^\{\s*/.exec(raw)[0].length, body = raw.slice(inside), [re, said] = QB_MARKS.find(([x]) => x.test(body));
  if (!said) return null;
  const at = text.indexOf(raw, from) + inside + (/ПО/.test(said) ? re.exec(body)[0].length : 0), line = text.slice(0, at).split('\n').length, start = text.lastIndexOf('\n', at - 1) + 1, end = text.indexOf('\n', at);
  return `{(${line}, ${at - start + 1})}: ${said}\n${text.slice(start, at)}<<?>>${text.slice(at, end < 0 ? undefined : end)}`;
}

/** { model, fields: Map(name -> field), main, picks, orders, dims, totals } of a text, or { error }. */
function qbRead(h, text) {
  const parsed = qsParse(text);
  if (!parsed.model) return parsed;
  const model = parsed.model, fields = new Map(), all = qbAll(model), last = model.queries.findLastIndex((q) => q.type === 'Select' && !q.into);
  const out = { model, fields, asks: all.some(({ s }) => (s.extensions || []).length), main: [], picks: null, orders: [], dims: [], optionalDims: null, optionalOrders: null, overall: false, last };
  const field = (name) => { const l = qbLow(name); if (!fields.has(l)) fields.set(l, { name, title: null, uses: [], field: false, filter: false, order: false, dim: false }); return fields.get(l); };
  const use = (name, more, flags) => { const f = field(name); f.uses.push(more); Object.assign(f, flags); return f; };
  // The fields of the queries, each part of a union by its own expression.
  const names = new Map();
  let nameless = 0;
  all.forEach(({ s, query, top, part }, at) => {
    if (!top || model.queries[query].type !== 'Select') return;
    if (!part) names.set(query, s.fields.map((f) => { nameless++; return f.alias || qbNameOf(f.expression, s) || 'Поле' + nameless; }));
    s.fields.forEach((f, i) => { const name = names.get(query)[i]; if (name) use(name, { at, role: 'main', expr: f.expression }, { field: true, filter: true, order: true }); });
    if (query === last && !part) out.main = names.get(query);
  });
  all.forEach(({ s, query }, at) => {
    for (const x of s.extensions || []) {
      const { role, list } = qbItems(x.raw);
      if (role === 'param') continue;
      for (const i of list) {
        const e = qbExpr(i.text), one = qbParts(e), known = one && one.length === 1 && names.get(query) && s.fields && s.fields.find((f, n) => qbLow(names.get(query)[n] || '') === qbLow(one[0]));
        const name = i.name || qbNameOf(e, s) || 'Поле' + ++nameless;
        use(name, { at, role, expr: known ? known.expression : e, star: i.star }, { pick: { field: true }, where: { filter: true }, order: { order: true }, totals: { dim: true } }[role]);
        if (query === last) { if (role === 'pick') (out.picks ||= []).push(name); if (role === 'totals') (out.optionalDims ||= []).push(name); if (role === 'order') (out.optionalOrders ||= []).push(name); }
      }
    }
    qbTables(s).forEach((t, table) => {
      const src = t.source, kind = src && src.type === 'Table' && QB_VIRTUAL.find(([re]) => re.test(src.name));
      if (!src || src.type !== 'Table') return;
      (src.params || []).forEach((p, slot) => {
        const raw = p && (p.type === 'AnnotatedExpression' ? p.annotation : p.type === 'RawExpression' && /^\{/.test(p.raw) ? p.raw : '');
        if (!raw) return;
        for (const i of qbItems(raw).list) { const e = qbExpr(i.text); use(i.name || (e.type === 'Parameter' ? e.name.replace(/^&/, '') : qbNameOf(e, s)) || 'Поле' + ++nameless, { at, role: 'param', table, slot, expr: e, star: i.star }, { filter: true }); }
      });
      if (!kind) return;
      const [, where, dates] = kind, own = src.name.split('.');
      const dims = h.a.index && h.a.index.registerFields ? (h.a.index.registerFields({ 'регистрсведений': 'InformationRegisters', 'регистрнакопления': 'AccumulationRegisters' }[qbLow(own[0])] || '-', own[1]) || []).filter((x) => x.dimension).map((x) => x.name) : [];
      const held = (slot) => { const p = (src.params || [])[slot]; return !!p && p.type !== 'RawExpression' && !(p.type === 'Literal' && p.raw === ''); };
      for (const name of dims) use(name, { at, role: 'param', table, slot: where, expr: { type: 'Identifier', name }, auto: true }, { filter: true });
      for (const name of dates) use(name, { at, role: 'param', table, slot: 0, expr: { type: 'Parameter', name }, auto: true, taken: held(0) }, { filter: true });
    });
  });
  const q = model.queries[last];
  if (q) {
    const closest = (e) => { const one = qbParts(e); const at = one && one.length === 1 ? out.main.findIndex((n) => qbLow(n || '') === qbLow(one[0])) : -1; return at >= 0 ? at : q.fields.findIndex((f) => qbSame(f.expression, e)); };
    const tail = qbTail(q);
    out.orders = (tail.orderBy || []).map((o) => { const i = closest(o.expression); return { item: o, name: i >= 0 ? out.main[i] : null, plain: o.expression.type === 'Identifier', desc: /^desc/i.test(o.direction || '') || o.descending === true }; });
    out.overall = !!(tail.totals && tail.totals.overall);
    out.dims = ((tail.totals && tail.totals.by) || []).map((b) => { const i = closest(b.expression); return { item: b, name: b.alias && fields.has(qbLow(b.alias)) ? b.alias : i >= 0 ? out.main[i] : b.alias || null }; });
  }
  return out;
}

// ---------- the fields as objects ----------
const qbSourceCols = (rec) => hRaw(rec.cols, 'list') || [];
// { name, path, title, uses, td, … } of a path over the builder's fields; undefined — no such one.
function qbField(h, b, path) {
  const [head, ...rest] = String(path).split('.'), root = b.sourceRec() ? qbSourceField(h, b, head) : b.offered(h).get(qbLow(head));
  if (!root) return undefined;
  let at = { path: root.name, name: root.name, title: b.titles.get(qbLow(root.name)) || root.name, root, rest: [], td: rest.length ? qbTypeOf(h, b, root) : undefined };
  for (const part of rest) {
    if (!at.td) return { ...at, path, name: path.replace(/\./g, ''), title: path, rest, td: null };
    const a = h.attrTypes(at.td, part);
    if (a === undefined) return undefined;
    const name = a ? a.name : part;
    at = { ...at, path: at.path + '.' + name, name: at.name + name, title: at.title + '.' + (a ? a.title : part), rest: [...at.rest, name], td: a ? a.td : null };
  }
  return at;
}
function qbSourceField(h, b, name) {
  const c = qbSourceCols(b.sourceRec()).find((x) => qbLow(hStr(x.state.get('имя')) || '') === qbLow(name));
  if (!c) return null;
  const on = (k) => qbOn(c.state.get(k));
  return { name: hStr(c.state.get('имя')), uses: [], field: on('поле'), filter: on('отбор') && !(c.td && !c.td.types.length), order: on('порядок'), dim: on('измерение'), td: c.td };
}
function qbTypeOf(h, b, root) {
  if (root.td !== undefined) return root.td;
  const r = b.read(h), u = root.uses.find((x) => x.role !== 'param') || root.uses[0];
  let td = null;
  if (u && u.role !== 'param') {
    const { s } = qbAll(r.model)[u.at], one = qsClone({ queries: [{ type: 'Select', fields: [{ expression: u.expr, alias: 'А' }], from: s.from }] });
    for (const t of qbTables(one.queries[0])) { delete t.optional; delete t.optionalEnd; if (t.source.type === 'Table') delete t.source.params; }
    try { const types = h.queryTypes(qsText(one), null); td = (types && types.get('а')) || null; } catch { td = null; }
    // The number of a field takes its place in the totals: both types are of the column.
    const q = r.model.queries[r.last] && qbTail(r.model.queries[r.last]), counted = td && q && q.totals && q.totals.fields.find((f) => f.expression.type === 'Aggregate' && /^count/i.test(f.expression.aggregateType) && f.expression.expression && qbLow((qbParts(f.expression.expression) || []).join('.')) === qbLow(root.name));
    if (counted && !td.types.includes('Число')) { const types = [...td.types, 'Число']; td = { k: 'typedesc', types, text: types.join(', ') }; }
  } else if (u && u.expr.type !== 'Parameter') {
    const t = qbTables(qbAll(r.model)[u.at].s)[u.table], parts = qbParts(u.expr);
    if (t && parts) { try { const types = h.queryTypes('ВЫБРАТЬ Т.' + parts.join('.') + ' КАК А ИЗ ' + t.source.name.split('.').slice(0, 2).join('.') + ' КАК Т', null); td = (types && types.get('а')) || null; } catch { td = null; } }
  }
  return (root.td = td);
}

// ДоступныеПоля: the fields by their names, those of a reference inside.
const QB_TREE = {
  closed: true,
  items: (h, rec) => qbTree(h, rec),
  get(h, rec, l) { const list = qbTree(h, rec); return list ? list.find((x) => qbLow(x.node.name) === l || qbLow(x.node.root.name) === l && !x.node.rest.length) : null; },
  method(h, rec, l, args) {
    const list = qbTree(h, rec);
    if (!list) return null;
    switch (l) {
      case 'количество': case 'count': return h.num(list.length);
      case 'получить': case 'get': return args[0] && args[0].k === 'num' ? list[Math.trunc(args[0].v)] || h.fail('Индекс находится за границами массива', h.hostNode) : null;
      case 'найти': case 'find': { const t = hStr(args[0]); return t == null ? null : list.find((x) => qbLow(x.own) === qbLow(t)) || h.UNDEF; }
      case 'индекс': case 'indexof': return h.num(list.indexOf(args[0]));
      default: return undefined;
    }
  },
};
function qbTree(h, rec) {
  if (rec.nodes) return rec.nodes;
  const b = rec.builder, one = (path, own) => { const node = qbField(h, b, path), x = hostRec(h, 'ПолеНастройки', QB_NODE, {}); x.node = node; x.own = own; x.builder = b; return x; };
  if (!rec.parent) {
    const names = b.sourceRec() ? qbSourceCols(b.sourceRec()).map((c) => hStr(c.state.get('имя'))) : [...b.offered(h).values()].map((f) => f.name);
    return (rec.nodes = names.sort((x, y) => x.localeCompare(y, 'ru')).map((n) => one(n, n)));
  }
  const node = rec.parent.node, td = node.rest.length ? node.td : qbTypeOf(h, b, node.root);
  if (!td) return null;
  const refs = td.types.filter((t) => /^\p{L}+Ссылка\.[^.]+$/u.test(t)).map((t) => t.replace('Ссылка.', '.')), names = new Map();
  for (const t of refs) { const list = h.a.schemaFields(t); if (!list) return null; for (const f of list) if (!/^(ссылка|представление)$/i.test(f.name)) names.set(qbLow(f.name), f.name); }
  return (rec.nodes = [...names.values()].map((n) => ({ n, f: qbField(h, b, node.path + '.' + n) })).filter((x) => x.f || refs.length).map(({ n, f }) => (f ? one(node.path + '.' + n, n) : Object.assign(one(node.path, n), { node: { ...node, path: node.path + '.' + n, name: node.name + n, title: node.title + '.' + n.replace(/(\p{Ll})(\p{Lu})/gu, (_, x, y) => x + ' ' + y.toLowerCase()), rest: [...node.rest, n], td: null } }))));
}
const QB_NODE = {
  closed: true,
  get(h, rec, l) {
    const n = rec.node, b = rec.builder;
    const flag = (k) => h.bool(n.rest.length ? !!n.root[k] : !!n.root[k]);
    switch (l) {
      case 'имя': case 'name': return h.str(rec.own);
      case 'путькданным': case 'datapath': return h.str(n.path);
      case 'представление': case 'presentation': return h.str(n.rest.length ? n.title.split('.').pop() : b.titles.get(qbLow(n.name)) || n.title);
      case 'поле': case 'field': return flag('field');
      case 'отбор': case 'filter': return flag('filter');
      case 'порядок': case 'order': return flag('order');
      case 'измерение': case 'dimension': return flag('dim');
      case 'типзначения': case 'valuetype': return n.rest.length ? n.td : qbTypeOf(h, b, n.root);
      case 'родитель': case 'parent': return h.UNDEF;
      case 'списокзначений': case 'valuelist': return h.valueList([]);
      case 'поля': case 'fields': if (!rec.inner) { rec.inner = hostRec(h, 'ПоляНастройки', QB_TREE, {}); rec.inner.parent = rec; rec.inner.builder = b; } return rec.inner;
      default: return undefined;
    }
  },
  set(h, rec, l, value, name) {
    const n = rec.node, key = { 'поле': 'field', field: 'field', 'отбор': 'filter', filter: 'filter', 'порядок': 'order', order: 'order', 'измерение': 'dim', dimension: 'dim' }[l];
    if (key) { if (value.k === 'bool') n.root[key] = value.v; return true; }
    if (l === 'представление' || l === 'presentation') { const t = hStr(value); if (t != null && !n.rest.length) rec.builder.titles.set(qbLow(n.name), t); return true; }
    if (QB_NODE.get(h, rec, l) !== undefined) h.fail('Поле объекта недоступно для записи (' + name + ')', h.hostNode);
    return false;
  },
};

// ---------- the settings ----------
const QB_RO = (h, name) => h.fail('Поле объекта недоступно для записи (' + name + ')', h.hostNode);
/** An item of a setting: its name, title and path, and what is its own. */
function qbItemHost(more) {
  const names = { 'имя': 'имя', name: 'имя', 'представление': 'представление', presentation: 'представление', 'путькданным': 'путькданным', datapath: 'путькданным', ...more.names };
  return {
    closed: true,
    get(h, rec, l) { const k = names[l]; if (!k) return undefined; const v = rec.state.get(k); return !v || v.k === 'unknown' ? null : v; },
    set(h, rec, l, value, name) {
      const k = names[l];
      if (!k) return false;
      if (k === 'имя' || k === 'путькданным' || k === 'типзначения') QB_RO(h, name);
      if (more.put && more.put(h, rec, k, value) !== undefined) return true;
      hSet(h, rec, k, k === 'представление' && value.k !== 'str' ? h.str(h.text(value) || '') : value);
      return true;
    },
    method: more.method,
  };
}
const QB_PICK = qbItemHost({ names: {} });
const QB_DIM = qbItemHost({
  names: { 'типизмерения': 'тип', dimensiontype: 'тип', 'макет': 'макет', template: 'макет', 'макетиерархии': 'макетиерархии', hierarchytemplate: 'макетиерархии', 'макетподвала': 'макетподвала', footertemplate: 'макетподвала',
    'макетподвалаиерархии': 'макетподвалаиерархии', hierarchyfootertemplate: 'макетподвалаиерархии', 'макетыуровней': 'макетыуровней', leveltemplates: 'макетыуровней', 'макетыподваловуровней': 'макетыподваловуровней', levelfootertemplates: 'макетыподваловуровней' },
  put: (h, rec, k, v) => { if (k === 'тип' && !itIsEnum(v, 'ТипИзмеренияПостроителяЗапроса|ТипИзмеренияПостроителяОтчета', 'QueryBuilderDimensionType|ReportBuilderDimensionType')) h.fail('Несоответствие типов', h.hostNode); },
});
const QB_ORDER = qbItemHost({ names: { 'направление': 'направление', direction: 'направление', 'данные': 'имя', data: 'имя' } });
const qbListKind = (k) => /списке|list/.test(k);
const QB_FILTER = qbItemHost({
  names: { 'значение': 'значение', value: 'значение', 'значениес': 'значениес', valuefrom: 'значениес', 'значениепо': 'значениепо', valueto: 'значениепо', 'использование': 'использование', use: 'использование', 'видсравнения': 'видсравнения', comparisontype: 'видсравнения', 'типзначения': 'типзначения', valuetype: 'типзначения' },
  put(h, rec, k, v) {
    if (k === 'использование' && v.k !== 'bool' && v.k !== 'unknown') h.fail('Несоответствие типов', h.hostNode);
    if (k === 'видсравнения') {
      if (v.k !== 'unknown' && !itIsEnum(v, 'ВидСравнения', 'ComparisonType')) h.fail('Несоответствие типов', h.hostNode);
      // A list of values takes the one there was.
      const was = qbListKind(qbKind(rec.state.get('видсравнения'))), now = qbListKind(qbKind(v)), held = rec.state.get('значение');
      hSet(h, rec, k, v);
      if (!was && now) hSet(h, rec, 'значение', h.valueList(held && held.k !== 'unknown' && !qbEmpty(h, rec, held) ? [[held, '', false]] : []));
      if (was && !now) hSet(h, rec, 'значение', held && held.items && held.items.length ? qbFit(h, rec, h.force(held.items[0].map.get('значение').value)) : qbFit(h, rec, h.UNDEF));
      return true;
    }
    if (/^значение/.test(k)) { hSet(h, rec, k, qbFit(h, rec, v)); return true; }
    return undefined;
  },
  method(h, rec, l, args) {
    if (l !== 'установить' && l !== 'set') return undefined;
    if (!args.length) h.fail('Недостаточно фактических параметров', h.hostNode);
    hSet(h, rec, 'значение', qbFit(h, rec, args[0]));
    hSet(h, rec, 'использование', hOk(args[1]) ? args[1] : h.bool(true));
    return h.UNDEF;
  },
});
const qbEmpty = (h, rec, v) => { const e = rec.empty; return v.k === 'undef' || (!!e && e.k === v.k && (v.k === 'mdenum' ? qbLow(e.text) === qbLow(v.text) : e.v === v.v)); };
// The value put into a filter is brought to the type of its field; a list goes only to a comparison with a list.
function qbFit(h, rec, v) {
  const list = qbListKind(qbKind(rec.state.get('видсравнения')));
  if (v && v.k === 'unknown') return null;
  if (list) return v.valueList ? v : h.valueList(v.k === 'undef' ? [] : [[v, '', false]]);
  if (!rec.td) return v;
  if (rec.td.types.includes('Строка') && ['rec', 'array', 'struct'].includes(v.k) && h.text(v) != null) return h.str(h.text(v));
  const fit = v.k === 'undef' && rec.empty ? rec.empty : h.adjust(rec.td, v);
  return fit || v;
}
const qbFilterText = (h, x) => {
  const title = hStr(x.state.get('представление')), v = x.state.get('значение'), kind = qbKind(x.state.get('видсравнения')), t = (k) => { const y = x.state.get(k), s = y && h.text(y); return s == null ? '' : '"' + s + '"'; };
  if (!v || v.k === 'unknown') return null;
  const sign = { 'равно': '=', equal: '=', 'неравно': '<>', notequal: '<>', 'больше': '>', greater: '>', 'больше или равно': '>=', 'меньше': '<', less: '<', 'большеилиравно': '>=', greaterorequal: '>=', 'меньшеилиравно': '<=', lessorequal: '<=' }[kind] || h.text(x.state.get('видсравнения'));
  return /^(интервал|interval)/.test(kind) ? title + ' ' + sign + ' ' + t('значениес') + ' - ' + t('значениепо') : title + ' ' + sign + ' ' + t('значение');
};

/** A collection of settings of a builder; add — what Добавить(Путь, Имя, …) makes of its arguments. */
function qbCollection(type, { add, insertAt, remove, method, get }) {
  const plain = itList(null, { keep: true });
  return {
    closed: true, type,
    items: plain.items,
    get(h, rec, l) { const list = hRaw(rec, 'list'); return !get ? undefined : !list ? null : list.find((x) => qbLow(hStr(x.state.get('имя')) || '') === l); },
    method(h, rec, l, args) {
      const list = hRaw(rec, 'list');
      const at = (x) => { if (x && x.k === 'unknown') return null; const i = list.indexOf(x); return i < 0 ? qbWrong(h, 1) : i; };
      if (!list && !/^(очистить|clear)$/.test(l)) return ['добавить', 'add', 'удалить', 'delete', 'сдвинуть', 'move'].includes(l) ? null : plain.method(h, rec, l, args);
      switch (l) {
        case 'добавить': case 'add': { if (!args.length) h.fail('Недостаточно фактических параметров', h.hostNode); const x = add(h, rec, args, list); hSet(h, rec, 'list', x ? hostRaw([...list, x]) : null); return x; }
        case 'вставить': case 'insert': {
          if (insertAt === undefined) return undefined;
          if (args.length <= insertAt) h.fail('Недостаточно фактических параметров', h.hostNode);
          const x = add(h, rec, args, list), n = args[insertAt] && args[insertAt].k === 'num' ? Math.trunc(args[insertAt].v) : list.length;
          hSet(h, rec, 'list', x ? hostRaw([...list.slice(0, n), x, ...list.slice(n)]) : null);
          return x;
        }
        case 'удалить': case 'delete': {
          const x = args[0], i = remove === 'index' ? (x && x.k === 'num' ? Math.trunc(x.v) : qbWrong(h, 1)) : at(x);
          hSet(h, rec, 'list', i === null ? null : hostRaw(list.filter((_, k) => k !== i)));
          return h.UNDEF;
        }
        case 'сдвинуть': case 'move': {
          const i = at(args[0]), by = args[1] && args[1].k === 'num' ? Math.trunc(args[1].v) : null;
          if (i === null || by === null) { hSet(h, rec, 'list', null); return h.UNDEF; }
          const to = Math.max(0, Math.min(list.length - 1, i + by)), rest = list.filter((_, k) => k !== i);
          hSet(h, rec, 'list', hostRaw([...rest.slice(0, to), list[i], ...rest.slice(to)]));
          return h.UNDEF;
        }
        case 'очистить': case 'clear': if (remove === 'index') return undefined; hSet(h, rec, 'list', hostRaw([])); return h.UNDEF;
        case 'индекс': case 'indexof': return h.num(list.indexOf(args[0]));
        case 'найти': case 'find': { const t = hStr(args[0]); return t == null ? null : list.find((x) => qbLow(hStr(x.state.get('имя')) || '') === qbLow(t)) || h.UNDEF; }
        case 'получитьдоступныеполя': case 'getavailablefields': return remove === 'index' || type === 'Порядок' ? rec.builder.tree(h) : undefined;
        default: return (method && method(h, rec, l, args, list)) ?? plain.method(h, rec, l, args);
      }
    },
  };
}
const qbFree = (list, name) => { const has = new Set(list.map((x) => qbLow(hStr(x.state.get('имя')) || ''))); let n = name; for (let i = 2; has.has(qbLow(n)); i++) n = name + i; return n; };
function qbMake(h, type, host, f, args, list, more) {
  const own = hOk(args[1]) ? hStr(args[1]) : null;
  const x = hostRec(h, type, host, { 'имя': h.str(list ? qbFree(list, own || f.name) : own || f.name), 'представление': h.str(f.title), 'путькданным': h.str(f.path), ...more });
  x.field = f;
  return x;
}
const qbPath = (h, args) => { const t = hStr(args[0]); return t == null && !(args[0] && args[0].k === 'unknown') ? qbWrong(h, 1) : t; };
const qbMissing = (h, text, path) => h.fail(text + ' "' + path + '"', h.hostNode);
const QB_PICKS = (type, item) => qbCollection(type, {
  insertAt: 2,
  add(h, rec, args, list) {
    const path = qbPath(h, args), b = rec.builder, f = path == null ? null : qbField(h, b, path);
    if (path == null) return null;
    return f && f.root.field && b.pickable(h, f.root.name) ? qbMake(h, item, QB_PICK, f, args, list, {}) : qbMissing(h, 'Поле не найдено.', path);
  },
});
const QB_DIMS = (type, item) => qbCollection(type, {
  insertAt: type.endsWith('Отчета') ? 5 : 3,
  add(h, rec, args, list) {
    const path = qbPath(h, args), b = rec.builder, f = path == null ? null : qbField(h, b, path);
    if (path == null) return null;
    if (!f || !b.dimension(h, f)) return qbMissing(h, 'Не найдено измерение.', path);
    return qbDim(h, b, item, f, args, list, hOk(args[2]) ? args[2] : null);
  },
});
function qbDim(h, b, item, f, args, list, type) {
  const own = type || qbEnum('Тип' + item.replace('Измерение', 'Измерения') + '.Элементы'), td = f.rest.length ? f.td : qbTypeOf(h, b, f.root);
  const flat = td && !td.types.some((t) => { const m = /^(\p{L}+)Ссылка\.(.+)$/u.exec(t); return m && h.hierarchical(m[1] + '.' + m[2]); });
  const x = qbMake(h, item, QB_DIM, f, args, list, { 'тип': flat ? qbEnum(own.text.replace(/\.[^.]*$/, '.Элементы')) : own, 'макет': args[3] && hOk(args[3]) ? args[3] : h.UNDEF, 'макетиерархии': args[4] && hOk(args[4]) ? args[4] : h.UNDEF, 'макетподвала': h.UNDEF, 'макетподвалаиерархии': h.UNDEF, 'макетыуровней': h.array([]), 'макетыподваловуровней': h.array([]) });
  return x;
}
const QB_FILTERS = qbCollection('Отбор', {
  insertAt: 3, remove: 'index', get: true,
  add(h, rec, args) {
    const path = qbPath(h, args), b = rec.builder, f = path == null ? null : qbField(h, b, path);
    if (path == null) return null;
    if (!f || !f.root.filter) return qbBad(h, 1);
    const td = f.rest.length ? f.td : qbTypeOf(h, b, f.root), empty = td ? h.emptyOf(td) : null, none = empty || (td ? h.UNDEF : { k: 'unknown', text: 'Отбор.' + f.name });
    const x = qbMake(h, 'ЭлементОтбора', QB_FILTER, f, args, null, { 'значение': none, 'значениес': none, 'значениепо': none, 'использование': h.bool(false), 'видсравнения': qbEnum('ВидСравнения.Равно'), 'типзначения': td || { k: 'unknown', text: 'ТипЗначения' } });
    if (hOk(args[2])) hSet(h, x, 'представление', args[2]);
    x.td = td; x.empty = none;
    x.shownBy = () => qbFilterText(h, x);
    return x;
  },
  method(h, rec, l, args, list) {
    if (l === 'сбросить' || l === 'reset') { for (const x of list) hSet(h, x, 'использование', h.bool(false)); return h.UNDEF; }
    return undefined;
  },
});
const QB_ORDERS = qbCollection('Порядок', {
  insertAt: 4, get: true,
  add(h, rec, args) {
    const path = qbPath(h, args), b = rec.builder, f = path == null ? null : qbField(h, b, path);
    if (path == null) return null;
    if (!f || !f.root.order) return qbBad(h, 1);
    const x = qbMake(h, 'ЭлементПорядка', QB_ORDER, f, args, null, { 'направление': hOk(args[3]) ? args[3] : qbEnum('НаправлениеСортировки.Возр') });
    if (hOk(args[2])) hSet(h, x, 'представление', args[2]);
    return x;
  },
  method(h, rec, l, args) {
    if (l !== 'установить' && l !== 'set') return undefined;
    const t = hStr(args[0]);
    if (t == null) { hSet(h, rec, 'list', null); return h.UNDEF; }
    const list = qbCut(t).map((x) => { const m = /^(\S+)(?:\s+(убыв|desc|возр|asc))?$/i.exec(x) || qbBad(h, 1); return QB_ORDERS.method(h, { ...rec, state: new Map([['list', hostRaw([])]]), host: rec.host, builder: rec.builder }, 'добавить', [h.str(m[1]), { omitted: true, k: 'undef' }, { omitted: true, k: 'undef' }, qbEnum('НаправлениеСортировки.' + (/^(убыв|desc)$/i.test(m[2] || '') ? 'Убыв' : 'Возр'))]); });
    hSet(h, rec, 'list', hostRaw(list));
    return h.UNDEF;
  },
});

// ---------- ОписаниеИсточникаДанных ----------
const QB_COLUMN = qbItemHost({ names: { 'отбор': 'отбор', filter: 'отбор', 'порядок': 'порядок', order: 'порядок', 'поле': 'поле', field: 'поле', 'измерение': 'измерение', dimension: 'измерение', 'итог': 'итог', total: 'итог' } });
delete QB_COLUMN.none;
const QB_COLUMNS = {
  closed: true,
  items: (h, rec) => hRaw(rec, 'list') || null,
  get: (h, rec, l) => { const list = hRaw(rec, 'list'); return list ? list.find((x) => qbLow(hStr(x.state.get('имя'))) === l) : null; },
  method: itList(null, { keep: true }).method,
};
const QB_SOURCE = {
  closed: true,
  get(h, rec, l) { return /^(колонки|columns)$/.test(l) ? rec.cols : /^(источникданных|datasource)$/.test(l) ? rec.state.get('data') : undefined; },
  set(h, rec, l, value, name) {
    if (/^(колонки|columns)$/.test(l)) QB_RO(h, name);
    if (!/^(источникданных|datasource)$/.test(l)) return false;
    qbSourceSet(h, rec, value);
    return true;
  },
};
function qbSourceSet(h, rec, x) {
  const data = qbRows(h, x);
  if (data === undefined) qbWrong(h, 1);
  hSet(h, rec, 'data', x);
  rec.rows = data;
  hSet(h, rec.cols, 'list', !data ? null : hostRaw(data.names.map((n) => {
    const yes = h.bool(true), c = hostRec(h, 'КолонкаОписанияИсточникаДанных', QB_COLUMN, { 'имя': h.str(n), 'путькданным': h.str(n), 'поле': yes, 'отбор': yes, 'порядок': yes, 'измерение': h.bool(false), 'итог': h.str('') });
    c.td = data.types(n);
    return c;
  })));
}
export function newSourceDescription(h, args) {
  const r = hostRec(h, 'ОписаниеИсточникаДанных', QB_SOURCE, { data: h.UNDEF });
  r.cols = hostRec(h, 'КолонкиОписанияИсточникаДанных', QB_COLUMNS, { list: hostRaw([]) });
  if (hOk(args[0])) qbSourceSet(h, r, args[0]); else if (args[0] && args[0].k === 'undef' && !args[0].omitted) qbWrong(h, 1);
  return r;
}
// The rows of a value table, of a result of a query or of the cells of a spreadsheet document (the first row names the columns):
// { names, types(name), columns, rows() }; null — not known, undefined — not one of these.
function qbRows(h, x) {
  if (x.k === 'unknown') return null;
  if (x.k === 'array' && x.valueTable) {
    const names = [...x.columns.keys()].map((l) => (x.columnNames && x.columnNames.get(l)) || l);
    return { names, types: (n) => (x.columnTypes && x.columnTypes.get(qbLow(n))) || (x.typeUnknown && x.typeUnknown.has(qbLow(n)) ? null : { k: 'typedesc', types: [], text: '' }), rows: () => (x.conds.some(Boolean) ? null : x.items.map((r) => new Map(names.map((n) => { const c = r.map && r.map.get(qbLow(n)); return [qbLow(n), c ? h.force(c.value) : h.UNDEF]; })))) };
  }
  if (x.k === 'rec' && x.type === 'РезультатЗапроса') {
    if (!x.result || !x.resultColumns) return null;
    const types = h.columnTypes(x);
    return { names: x.resultColumns, types: (n) => types.get(qbLow(n)) || null, rows: () => (x.totals ? x.totals.flat(x.totals.roots).filter((n) => n.type === 'detail').map((n) => n.row) : x.result) };
  }
  if (x.k === 'rec' && x.doc && x.area && tabIs(x.doc)) {
    const a = x.area, text = (r, c) => { const t = h.member(x.doc.host.method(h, x.doc, 'область', [h.num(r), h.num(c)]), 'Текст'); return t && t.k === 'str' ? t.v : ''; }, names = [], cols = [];
    for (let c = a.c1; c <= a.c2; c++) { const n = (text(a.r1, c).match(/[\p{L}\d_]+/gu) || []).map((w) => w[0].toUpperCase() + w.slice(1)).join('').replace(/^\d/, '_'); if (n) { names.push(n); cols.push(c); } }
    const td = { k: 'typedesc', types: ['Строка'], text: 'Строка' };
    return { names, types: () => td, rows: () => Array.from({ length: a.r2 - a.r1 }, (_, i) => new Map(names.map((n, k) => [qbLow(n), h.str(text(a.r1 + 1 + i, cols[k]))]))) };
  }
  return undefined;
}

// ---------- the query ----------
const qbAnd = (was, list) => list.reduce((a, b) => (a ? { type: 'BinaryOp', operator: 'AND', left: a, right: b } : b), was && was.type === 'BinaryOp' && /^or$/i.test(was.operator) ? { ...was, _parens: true } : was || null);
const QB_LIKE = (t) => '%' + t + '%';
// A condition of a filter over an expression: its text, the parameters put through give(value) -> &name.
function qbCondition(h, item, expr, give) {
  const kind = qbKind(item.state.get('видсравнения')), v = (k) => { const x = item.state.get(k); return give(x && x.k !== 'unknown' ? x : null); }, held = item.state.get('значение');
  const sign = { 'равно': '=', equal: '=', 'неравно': '<>', notequal: '<>', 'больше': '>', greater: '>', 'большеилиравно': '>=', greaterorequal: '>=', 'меньше': '<', less: '<', 'меньшеилиравно': '<=', lessorequal: '<=' }[kind];
  if (sign) return [`${expr} ${sign} ${v('значение')}`];
  const like = () => give(held && held.k === 'str' ? h.str(QB_LIKE(held.v)) : held && held.k !== 'unknown' ? h.str(QB_LIKE(h.text(held) || '')) : null);
  switch (kind) {
    case 'содержит': case 'contains': return [`${expr} ПОДОБНО ${like()}`];
    case 'несодержит': case 'notcontains': return [`НЕ ${expr} ПОДОБНО ${like()}`];
    case 'всписке': case 'inlist': return [`${expr} В (${v('значение')})`];
    case 'невсписке': case 'notinlist': return [`НЕ ${expr} В (${v('значение')})`];
    case 'виерархии': case 'inhierarchy': case 'вспискепоиерархии': case 'inlistbyhierarchy': return [`${expr} В ИЕРАРХИИ (${v('значение')})`];
    case 'невиерархии': case 'notinhierarchy': case 'невспискепоиерархии': case 'notinlistbyhierarchy': return [`НЕ ${expr} В ИЕРАРХИИ (${v('значение')})`];
    case 'интервал': case 'interval': return [`${expr} > ${v('значениес')}`, `${expr} < ${v('значениепо')}`];
    case 'интервалвключаяграницы': case 'intervalincludingbounds': return [`${expr} >= ${v('значениес')}`, `${expr} <= ${v('значениепо')}`];
    case 'интервалвключаяначало': case 'intervalincludinglowerbound': return [`${expr} >= ${v('значениес')}`, `${expr} < ${v('значениепо')}`];
    case 'интервалвключаяокончание': case 'intervalincludingupperbound': return [`${expr} > ${v('значениес')}`, `${expr} <= ${v('значениепо')}`];
    default: return null;
  }
}
const qbDeep = (e, rest) => { if (!rest.length) return e; const p = qbParts(e); return p ? { type: 'CompoundIdentifier', parts: [...p, ...rest] } : { type: 'RawExpression', raw: qbText(e) + '.' + rest.join('.') }; };
const qbHolds = (node, test) => !!node && typeof node === 'object' && (test(node) || Object.values(node).some((x) => qbHolds(x, test)));
const qbAggregate = (e) => qbHolds(e, (x) => x.type === 'Aggregate');
const qbMentions = (node, skip) => { const out = new Set(); const go = (x) => { if (!x || typeof x !== 'object' || skip.has(x)) return; if (x.type === 'CompoundIdentifier') out.add(qbLow(x.parts[0])); else if (x.type === 'RawExpression') for (const m of x.raw.matchAll(/([\p{L}_][\p{L}\d_]*)\./gu)) out.add(qbLow(m[1])); Object.values(x).forEach(go); }; go(node); return out; };
// The optional joins nothing refers to leave the query.
function qbJoins(s) {
  const lists = [], go = (x) => { if (x.joins) { lists.push(x); x.joins.forEach(go); } if (x.source && x.source.type === 'JoinedTable') x.source.clauses.forEach(go); };
  (s.from || []).forEach(go);
  for (const o of lists.reverse()) {
    const blocks = [];
    for (const j of o.joins) { if (j.optional) blocks.push([j]); else if (blocks.length && blocks.open) blocks[blocks.length - 1].push(j); blocks.open = (blocks.open || j.optional) && !j.optionalEnd; }
    for (const b of blocks.reverse()) {
      const names = qbMentions({ ...s, unions: null, extensions: null }, new Set(b));
      if (!b.some((j) => names.has(qbLow(j.alias || '')))) o.joins = o.joins.filter((j) => !b.includes(j));
    }
    for (const j of o.joins) { delete j.optional; delete j.optionalEnd; }
    if (!o.joins.length) delete o.joins;
  }
}

/** The query of the settings: { text, params: [[name, value]] }; null — not known. */
function qbQuery(h, b) {
  const r = b.read(h, true), lists = b.lists(), params = [];
  if (!lists) return null;
  const model = qsClone(r.model), all = qbAll(model), q = model.queries[r.last], { picks, dims, orders, filters } = lists;
  const give = (v) => { const n = 'Параметр' + (params.length + 1); params.push([n, v]); return '&' + n; };
  const used = filters.filter((f) => qbOn(f.state.get('использование')));
  if (filters.some((f) => f.state.get('использование').k === 'unknown')) return null;
  let lost = false;
  const conds = (f, u) => { const c = qbCondition(h, f, qbText(qbDeep(u.expr, f.field.rest)), give); if (!c) lost = true; return c || []; };
  all.forEach(({ s }, at) => {
    const tables = qbTables(s), taken = new Set();
    tables.forEach((t, table) => {
      if (!t.source || t.source.type !== 'Table') return;
      const put = new Map();
      for (const f of used) for (const u of f.field.root.uses) {
        if (u.role !== 'param' || u.at !== at || u.table !== table || u.taken) continue;
        taken.add(f);
        if (!put.has(u.slot)) put.set(u.slot, []);
        if (u.expr.type === 'Parameter') { const v = f.state.get('значение'); put.get(u.slot).push(give(v.k === 'unknown' ? null : v)); } else put.get(u.slot).push(...conds(f, u));
      }
      const params = (t.source.params || []).map((p) => (p && p.type === 'AnnotatedExpression' ? p.expression : p && p.type === 'RawExpression' && /^\{/.test(p.raw) ? { type: 'RawExpression', raw: '' } : p));
      for (const [slot, list] of put) {
        while (params.length <= slot) params.push({ type: 'RawExpression', raw: '' });
        const was = qbText(params[slot]), every = was && was !== 'NULL' ? [was, ...list] : list;
        params[slot] = { type: 'RawExpression', raw: every.length > 1 ? '(' + every[0] + ') И ' + every.slice(1).join(' И ') : every[0] };
      }
      if (params.length) t.source.params = params;
    });
    const where = [], having = [];
    for (const f of used) {
      const own = f.field.root.uses.filter((u) => u.at === at), asked = own.filter((u) => u.role === 'where');
      for (const u of asked.length ? asked : taken.has(f) ? [] : own.filter((u) => u.role === 'main').slice(0, 1)) {
        const c = conds(f, u);
        if (c.length) (qbAggregate(u.expr) ? having : where).push({ type: 'RawExpression', raw: c.join('\n\t\t\tИ ') });
      }
    }
    if (where.length) s.where = qbAnd(s.where, where);
    if (having.length) s.having = { type: 'RawExpression', raw: [...(s.having ? [qbText(s.having)] : []), ...having.map((x) => x.raw)].join(' И\n\t') };
  });
  if (q) qbFields(h, b, r, q, { picks, dims, orders });
  for (const { s } of all) { qbJoins(s); delete s.extensions; }
  if (lost) return null;
  const text = q && !q.fields.length ? '' : (qsText(model) || '').replace(/В ИЕРАРХИИ\(/g, 'В ИЕРАРХИИ (').replace(/ИТОГИ\nПО\n/g, 'ИТОГИ ПО\n');
  return { text, params: [...params, ...[...(b.params ? b.params.map.values() : [])].map((f) => [f.name, h.force(f.value)])] };
}
function qbFields(h, b, r, q, { picks, dims, orders }) {
  const filled = b.filled(), parts = qbStatements(q), mainIndex = new Map(r.main.map((n, i) => [qbLow(n || ''), i]));
  const first = parts.map((s) => s.fields), at = (n) => mainIndex.get(qbLow(n));
  const exprs = (f) => { const i = at(f.root.name), pick = f.root.uses.find((u) => u.role === 'pick' || u.role === 'totals') || f.root.uses[0]; return parts.map((_, p) => qbDeep(i !== undefined ? first[p][i].expression : pick.expr, f.rest)); };
  const named = (n) => qbField(h, b, n), list = [], has = new Set();
  const put = (f, name) => { const l = qbLow(f.path); if (has.has(l)) return; has.add(l); list.push({ name, exprs: exprs(f), l }); };
  if (filled || r.picks) {
    const chosen = picks.filter((x, i) => !picks.slice(i + 1).some((y) => qbLow(y.field.path) === qbLow(x.field.path)));
    for (const d of dims) if (!d.field.rest.length) put(d.field, d.field.name);
    if (!filled) for (const n of r.main) if (!r.picks.some((p) => qbLow(p) === qbLow(n))) put(named(n), n);
    for (const x of chosen) put(x.field, x.field.rest.length ? hStr(x.state.get('имя')) : x.field.name);
    for (const d of dims) if (d.field.rest.length) put(d.field, d.field.name);
    if (!dims.length) for (const d of r.dims) if (d.name && (r.optionalDims || []).some((n) => qbLow(n) === qbLow(d.name)) && !has.has(qbLow(d.name))) { put(named(d.name), d.name); list.unshift(list.pop()); }
  } else r.main.forEach((n, i) => { has.add(qbLow(n)); list.push({ name: n, l: qbLow(n), exprs: parts.map((_, p) => first[p][i].expression) }); });
  parts.forEach((s, p) => {
    const was = s.fields;
    s.fields = list.map((x) => (p ? { expression: x.exprs[p] } : { expression: x.exprs[p], alias: x.name }));
    if (!s.groupBy || !s.groupBy.length) return;
    const now = s.fields.filter((f) => !qbAggregate(f.expression)), gone = was.filter((f) => !s.fields.some((x) => qbSame(x.expression, f.expression)));
    s.groupBy = s.groupBy.filter((g) => !gone.some((f) => qbSame(f.expression, g)));
    for (const f of now) if (!/^(Literal|Parameter)$/.test(f.expression.type) && !s.groupBy.some((g) => qbSame(g, f.expression))) s.groupBy.push(f.expression);
    if (!s.groupBy.length) delete s.groupBy;
  });
  // The order of the settings, then what of the text's own they do not hold.
  const made = orders.map((o) => {
    const root = o.field.root, asked = root.uses.find((u) => u.role === 'order'), was = r.orders.find((x) => x.name && qbLow(x.name) === qbLow(root.name)), desc = /^(убыв|desc)$/.test(qbKind(o.state.get('направление')));
    const expr = o.field.rest.length ? qbDeep((root.uses.find((u) => u.role === 'main') || asked || root.uses[0]).expr, o.field.rest) : asked ? asked.expr : was ? was.item.expression : at(root.name) !== undefined ? { type: 'Identifier', name: root.name } : root.uses[0].expr;
    const like = was ? was.item : r.orders[0] ? r.orders[0].item : {};
    return { ...Object.fromEntries(Object.entries(like).filter(([k]) => k !== 'direction' && k !== 'descending')), expression: qbPlain(expr, root, asked), ...(desc ? { direction: 'Desc' } : {}) };
  });
  const same = (x, y) => qbText(x.expression) === qbText(y.expression);
  const own = !filled && !orders.length ? r.orders.map((x) => x.item) : r.orders.filter((x) => !x.plain || (r.optionalOrders || []).some((n) => qbLow(n) === qbLow(x.name || ''))).map((x) => x.item);
  const tail = qbTail(q);
  tail.orderBy = [...made, ...own.filter((x) => !made.some((m) => same(m, x)))];
  if (!tail.orderBy.length) delete tail.orderBy;
  // The totals over the fields left.
  const asks = (e) => { const out = []; const go = (x) => { if (!x || typeof x !== 'object') return; const p = qbParts(x); if (p) out.push(qbLow(p.length > 1 ? p[p.length - 1] : p[0])); else Object.values(x).forEach(go); }; go(e); return out; };
  const totals = tail.totals, by = dims.map((d) => {
    const kind = qbKind(d.state.get('тип')), name = d.field.name;
    return { expression: { type: 'Identifier', name }, alias: name, ...(/^(иерархия|hierarchy)$/.test(kind) ? { hierarchy: true, hierarchyType: 'All' } : /^(толькоиерархия|hierarchyonly)$/.test(kind) ? { hierarchy: true, hierarchyType: 'OnlyHierarchy' } : {}) };
  });
  const left = dims.length ? [] : r.dims.filter((d) => !filled || (r.optionalDims || []).some((n) => qbLow(n) === qbLow(d.name || ''))).map((d) => ({ ...d.item, expression: d.name ? { type: 'Identifier', name: d.name } : d.item.expression }));
  const groups = [...by, ...left];
  if (!totals && !by.length) return;
  tail.totals = { ...(totals || {}), fields: ((totals && totals.fields) || []).filter((f) => !filled && !r.picks ? true : asks(f.expression).every((n) => list.some((x) => qbLow(x.name) === n))), by: groups, overall: !!(totals && totals.overall) };
  if (!groups.length && !tail.totals.overall) delete tail.totals;
}
const qbPlain = (expr) => expr;

// ---------- the builders ----------
const QB_TEXT_PROPS = { 'текст': 'text', text: 'text', 'параметры': 'params', parameters: 'params', 'результат': 'result', result: 'result', 'выбранныеполя': 'picks', selectedfields: 'picks', 'отбор': 'filters', filter: 'filters', 'порядок': 'orders', order: 'orders',
  'доступныеполя': 'tree', availablefields: 'tree', 'источникданных': 'source', datasource: 'source', 'добавлениепредставлений': 'shown', presentationadding: 'shown' };
const QB_QUERY_PROPS = { ...QB_TEXT_PROPS, 'измерения': 'rows', dimensions: 'rows' };
const QB_REPORT_PROPS = { ...QB_TEXT_PROPS, 'измерениястроки': 'rows', rowdimensions: 'rows', 'измеренияколонки': 'across', columndimensions: 'across' };
/** Options of a report: name -> [English name, kind (b — logical, the name of an enumeration, t — a template, s — a text), its value]. */
const QB_OPTIONS = new Map();
for (const line of `автодетальныезаписи autodetailrecords b 1|выводитьдетальныезаписи putdetailrecords b 1|выводитьзаголовокотчета putreportheader b 1|выводитьобщиеитоги putoveralls b 1|выводитьподвалотчета putreportfooter b 1
выводитьподвалтаблицы puttablefooter b 1|выводитьшапкутаблицы puttableheader b 1|обрабатыватьпрерываниепользователя processuserinterruption b 1|отображатьсостояние showstatus b 1
заполнениерасшифровки detailfilltype ВидЗаполненияРасшифровкиПостроителяОтчета НеЗаполнять|размещениеизмеренийвколонках dimensionsplacementoncolumns ТипРазмещенияИзмерений Отдельно|размещениеизмеренийвстроках dimensionsplacementonrows ТипРазмещенияИзмерений Отдельно
размещениеитоговвколонках totalsplacementoncolumns ТипРазмещенияИтогов Заголовок|размещениеитоговвстроках totalsplacementonrows ТипРазмещенияИтогов Заголовок
размещениереквизитовизмеренийвколонках dimensionattributeplacementincolumns ТипРазмещенияРеквизитовИзмерений Отдельно|размещениереквизитовизмеренийвстроках dimensionattributeplacementinrows ТипРазмещенияРеквизитовИзмерений Отдельно
макетдетальныхзаписей detailrecordstemplate t|макетзаголовкаотчета reportheadertemplate t|макетобщихитогов overallstemplate t|макетоформления appearancetemplate t|макетподвалаотчета reportfootertemplate t|макетподвалатаблицы tablefootertemplate t|макетшапкитаблицы tableheadertemplate t|текстзаголовка headertext s`.split(/[|\n]/)) {
  const [ru, en, kind, value] = line.split(' '), d = { key: 'o:' + ru, kind, value: (h) => (kind === 'b' ? h.bool(true) : kind === 's' ? h.str('') : kind === 't' ? h.UNDEF : qbEnum(kind + '.' + value)) };
  QB_OPTIONS.set(ru, d); QB_OPTIONS.set(en, d);
}
const qbBuilder = (report) => ({
  closed: true, report,
  get(h, rec, l) {
    const k = (report ? QB_REPORT_PROPS : QB_QUERY_PROPS)[l];
    switch (k) {
      case 'text': case 'shown': return rec.state.get(k);
      case 'params': return rec.params;
      case 'result': return rec.state.get('result') || (rec.result ||= Object.assign(h.newRec('РезультатЗапроса'), { exactType: true, shown: '' }));
      case 'source': return rec.state.get('source');
      case 'tree': return rec.tree(h);
      case 'picks': case 'filters': case 'orders': case 'rows': case 'across': if (!rec.sourceRec()) rec.read(h); return rec[k];
      default: break;
    }
    if (!report) return undefined;
    if (l === 'макет' || l === 'template') { const own = rec.state.get('template'); return own.k === 'undef' ? qbTemplate(h, rec) : own; }
    if (l === 'условноеоформление' || l === 'conditionalappearance') return rec.looks;
    const d = QB_OPTIONS.get(l);
    return d ? rec.state.get(d.key) : undefined;
  },
  set(h, rec, l, value, name) {
    const k = (report ? QB_REPORT_PROPS : QB_QUERY_PROPS)[l];
    if (k === 'text') {
      if (value.k !== 'str' && value.k !== 'unknown') h.fail('Несоответствие типов', h.hostNode);
      hSet(h, rec, 'text', value); rec.reset(h);
      return true;
    }
    if (k === 'shown') { if (!itIsEnum(value, 'ТипДобавленияПредставлений', 'PresentationAdditionType')) h.fail('Несоответствие типов', h.hostNode); hSet(h, rec, 'shown', value); return true; }
    if (k === 'source') {
      if (value.k !== 'undef' && value.k !== 'unknown' && value.host !== QB_SOURCE) h.fail('Несоответствие типов', h.hostNode);
      hSet(h, rec, 'source', value); rec.reset(h);
      return true;
    }
    if (k) return QB_RO(h, name);
    if (!report) return false;
    if (l === 'макет' || l === 'template') { if (!tabIs(value) && value.k !== 'undef' && value.k !== 'unknown') h.fail('Несоответствие типов', h.hostNode); hSet(h, rec, 'template', value); return true; }
    if (l === 'условноеоформление' || l === 'conditionalappearance') QB_RO(h, name);
    const d = QB_OPTIONS.get(l);
    if (!d) return false;
    if ((d.kind === 'b' && value.k !== 'bool' && value.k !== 'unknown') || (/^[А-Я]/.test(d.kind) && value.k !== 'unknown' && !(value.k === 'enum'))) h.fail('Несоответствие типов', h.hostNode);
    hSet(h, rec, d.key, (d.kind === 's' || (d.kind === 't' && !tabIs(value) && value.k !== 'unknown')) && value.k !== 'str' ? h.str(h.text(value) || '') : value);
    return true;
  },
  method(h, rec, l, args) {
    switch (l) {
      case 'выполнить': case 'execute': { const r = qbRun(h, rec); hSet(h, rec, 'result', r === undefined ? h.UNDEF : r); return h.UNDEF; }
      case 'заполнитьнастройки': case 'fillsettings': rec.fill(h); return h.UNDEF;
      case 'получитьзапрос': case 'getquery': {
        if (rec.sourceRec()) h.fail('Метод недоступен при работе с источником данных', h.hostNode);
        const made = rec.state.get('text').k === 'unknown' ? null : qbQuery(h, rec);
        return made ? h.newQuery(h.str(made.text), made.params.map(([n, v]) => [n, v || { k: 'unknown', text: n }])) : null;
      }
      case 'настроитьрасшифровку': case 'initdetails': qbDetails(h, rec, args); return h.UNDEF;
      default: break;
    }
    if (!report) return undefined;
    switch (l) {
      case 'вывести': case 'put': {
        if (hOk(args[0]) && !tabIs(args[0]) && args[0].k !== 'unknown') qbWrong(h, 1);
        const r = qbRun(h, rec);
        hSet(h, rec, 'result', r === undefined ? h.UNDEF : r);
        if (hOk(args[0]) && tabIs(args[0])) qbPut(h, rec, args[0], r);
        return h.UNDEF;
      }
      case 'оформитьмакет': case 'applyappearancetemplate': if (rec.state.get('template').k === 'undef') hSet(h, rec, 'template', qbTemplate(h, rec)); return h.UNDEF;
      case 'получитьнастройки': case 'getsettings': {
        const r = hostRec(h, 'НастройкиПостроителяОтчета', { closed: true, get: () => undefined }, {});
        r.held = ['filters', 'orders', 'dims', 'picks', 'looks'].map((k, i) => (hOk(args[i]) && args[i].k === 'bool' && !args[i].v ? null : rec.held(h, k)));
        return r;
      }
      case 'установитьнастройки': case 'setsettings': {
        if (!args[0] || !args[0].held) return args[0] && args[0].k === 'unknown' ? (rec.lose(h), h.UNDEF) : qbWrong(h, 1);
        ['filters', 'orders', 'dims', 'picks', 'looks'].forEach((k, i) => { if (args[0].held[i] && !(hOk(args[i + 1]) && args[i + 1].k === 'bool' && !args[i + 1].v)) rec.hold(h, args[0].held[i]); });
        return h.UNDEF;
      }
      default: return undefined;
    }
  },
});
const QB_QUERY = qbBuilder(false), QB_REPORT = qbBuilder(true);
const QB_LOOK_ITEM = qbItemHost({ names: { 'использование': 'использование', use: 'использование', 'заголовок': 'представление', title: 'представление', 'отбор': 'отбор', filter: 'отбор', 'область': 'область', area: 'область', 'оформление': 'оформление', appearance: 'оформление' } });

export function newQueryBuilder(h, args, report = false) {
  const what = report ? 'Отчета' : 'Запроса', state = { text: h.str(''), source: h.UNDEF, filled: hostRaw(false), shown: qbEnum('ТипДобавленияПредставлений.Добавлять'), template: h.UNDEF };
  if (report) for (const d of QB_OPTIONS.values()) state[d.key] = d.value(h);
  const b = hostRec(h, 'Построитель' + what, report ? QB_REPORT : QB_QUERY, state);
  const coll = (type, host) => { const r = hostRec(h, type, host, { list: hostRaw([]) }); r.builder = b; return r; };
  b.picks = coll('ПоляПостроителя' + what, QB_PICKS('ПоляПостроителя' + what, 'ПолеПостроителя' + what));
  b.rows = coll('ИзмеренияПостроителя' + what, QB_DIMS('ИзмеренияПостроителя' + what, 'ИзмерениеПостроителя' + what));
  if (report) b.across = coll('ИзмеренияПостроителя' + what, QB_DIMS('ИзмеренияПостроителя' + what, 'ИзмерениеПостроителя' + what));
  b.filters = coll('Отбор', QB_FILTERS);
  b.filters.shownBy = () => { const list = hRaw(b.filters, 'list'), used = list && list.filter((x) => qbOn(x.state.get('использование'))).map((x) => qbFilterText(h, x)); return !used || used.includes(null) ? null : used.join(', '); };
  b.orders = coll('Порядок', QB_ORDERS);
  b.looks = coll('УсловноеОформление', qbCollection('УсловноеОформление', { insertAt: 2, get: true, add: (hh, rec, a) => hostRec(hh, 'ЭлементУсловногоОформления', QB_LOOK_ITEM, { 'имя': a[0], 'представление': hOk(a[1]) ? a[1] : a[0], 'использование': hh.bool(true), 'отбор': b.filters, 'область': hh.UNDEF, 'оформление': hh.UNDEF }) }));
  b.params = h.structOf([], false);
  b.titles = new Map();
  b.sourceRec = () => { const s = b.state.get('source'); return s.host === QB_SOURCE ? s : null; };
  b.filled = () => !!hRaw(b, 'filled');
  b.lists = () => { const all = { picks: hRaw(b.picks, 'list'), rows: hRaw(b.rows, 'list'), across: b.across ? hRaw(b.across, 'list') : [], orders: hRaw(b.orders, 'list'), filters: hRaw(b.filters, 'list') }; return Object.values(all).every(Boolean) ? { ...all, dims: [...all.rows, ...all.across] } : null; };
  b.read = (hh, strict = false) => {
    const t = hStr(b.state.get('text'));
    if (t == null) return { fields: new Map(), main: [], orders: [], dims: [], model: { queries: [] }, unknown: true };
    if (strict && !t.trim()) hh.refuseQuery(t);
    if (b.memo && b.memo.text === t) return b.memo.read;
    if (!t.trim()) { b.memo = { text: t, read: { fields: new Map(), main: [], orders: [], dims: [], picks: null, model: { queries: [] }, last: -1 } }; return b.memo.read; }
    const read = qbRead(hh, t);
    if (read.error) { hh.refuseQuery(t, read.refused); return { fields: new Map(), main: [], orders: [], dims: [], model: { queries: [] }, unknown: true }; }
    hh.checkQuery(t);
    for (const { s } of qbAll(read.model)) for (const x of s.extensions || []) { const said = qbMarkError(t, x.raw, 0); if (said) hh.fail(said, hh.hostNode); }
    b.memo = { text: t, read };
    return read;
  };
  b.offered = (hh) => { const r = b.read(hh); return b.opening || b.filled() || r.asks ? r.fields : new Map(); };
  b.tree = (hh) => { if (!b.treeRec || b.treeOf !== b.key()) { b.treeRec = hostRec(hh, 'ПоляНастройки', QB_TREE, {}); b.treeRec.builder = b; b.treeOf = b.key(); } return b.treeRec; };
  b.key = () => b.sourceRec() || hStr(b.state.get('text')) + b.filled();
  b.pickable = (hh, name) => { if (b.sourceRec() || b.filled()) return true; const r = b.read(hh); return !!r.picks && r.picks.some((n) => qbLow(n) === qbLow(name)); };
  b.dimension = (hh, f) => { if (b.sourceRec()) return f.root.dim; const r = b.read(hh), l = qbLow(f.root.name), dims = [...r.dims.map((d) => d.name), ...(r.optionalDims || [])]; return dims.some((n) => n && qbLow(n) === l); };
  b.list = (hh, rec, items) => hSet(hh, rec, 'list', hostRaw(items));
  const pick = (hh, n, list) => { const f = qbField(hh, b, n); return f ? qbMake(hh, 'ПолеПостроителя' + what, QB_PICK, f, [], list, {}) : null; };
  const many = (names, make) => names.reduce((list, n) => { const x = make(n, list); return x ? [...list, x] : list; }, []);
  const dim = (hh, d, list) => { const f = d.name && qbField(hh, b, d.name), kind = d.item && d.item.hierarchy ? (d.item.hierarchyType === 'OnlyHierarchy' ? 'ТолькоИерархия' : 'Иерархия') : 'Элементы'; return f ? qbDim(hh, b, 'ИзмерениеПостроителя' + what, f, [], list, qbEnum('ТипИзмеренияПостроителя' + what + '.' + kind)) : null; };
  // What the settings are before anything is set: of a source — all its fields, of a text — those it both reads and lets be chosen.
  b.reset = (hh) => {
    hSet(hh, b, 'filled', hostRaw(false));
    b.titles = new Map();
    for (const c of [b.picks, b.rows, b.across, b.orders, b.filters]) if (c) b.list(hh, c, []);
    const src = b.sourceRec();
    if (src) { b.list(hh, b.picks, many(qbSourceCols(src).filter((c) => qbOn(c.state.get('поле'))).map((c) => hStr(c.state.get('имя'))), (n, list) => pick(hh, n, list))); return; }
    if (hStr(b.state.get('text')) == null) { b.lose(hh); return; }
    const r = b.read(hh);
    if (r.picks) b.list(hh, b.picks, many(r.picks.filter((n) => r.main.some((m) => qbLow(m) === qbLow(n))), (n, list) => pick(hh, n, list)));
    if (r.optionalDims) b.list(hh, b.rows, many(r.dims.filter((d) => r.optionalDims.some((n) => qbLow(n) === qbLow(d.name || ''))), (d, list) => dim(hh, d, list)));
  };
  b.fill = (hh) => {
    const src = b.sourceRec(), keep = hRaw(b.filters, 'list');
    if (src) {
      hSet(hh, b, 'filled', hostRaw(true));
      b.list(hh, b.picks, many(qbSourceCols(src).filter((c) => qbOn(c.state.get('поле'))).map((c) => hStr(c.state.get('имя'))), (n, list) => pick(hh, n, list)));
      b.list(hh, b.rows, many(qbSourceCols(src).filter((c) => qbOn(c.state.get('измерение'))).map((c) => hStr(c.state.get('имя'))), (n, list) => dim(hh, { name: n }, list)));
      return;
    }
    if (hStr(b.state.get('text')) == null) return;
    const r = b.read(hh);
    hSet(hh, b, 'filled', hostRaw(true));
    const names = [...(r.picks || []), ...r.main.filter((n) => !(r.picks || []).some((p) => qbLow(p) === qbLow(n)))];
    b.list(hh, b.picks, many(names, (n, list) => pick(hh, n, list)));
    b.list(hh, b.rows, many(r.dims, (d, list) => dim(hh, d, list)));
    if (b.across) b.list(hh, b.across, []);
    b.list(hh, b.orders, many(r.orders.filter((o) => o.name), (o) => qbMake(hh, 'ЭлементПорядка', QB_ORDER, qbField(hh, b, o.name), [], null, { 'направление': qbEnum('НаправлениеСортировки.' + (o.desc ? 'Убыв' : 'Возр')) })));
    b.list(hh, b.filters, keep || []);
  };
  b.lose = (hh) => { for (const c of [b.picks, b.rows, b.across, b.orders, b.filters]) if (c) hSet(hh, c, 'list', null); };
  b.held = (hh, k) => (k === 'dims' ? [b.rows, b.across] : [b[k]]).filter(Boolean).map((c) => [c, (hRaw(c, 'list') || []).map((x) => [x, new Map(x.state)])]);
  b.hold = (hh, sets) => { for (const [c, list] of sets) { const own = c.builder === b ? c : c.type === 'Отбор' ? b.filters : c.type === 'Порядок' ? b.orders : /^Поля/.test(c.type) ? b.picks : c.type === 'УсловноеОформление' ? b.looks : c === c.builder.across ? b.across : b.rows; b.list(hh, own, list.map(([x, state]) => { const y = hostRec(hh, x.type, x.host, Object.fromEntries(state)); y.field = x.field; y.td = x.td; y.empty = x.empty; if (x.shownBy) y.shownBy = () => qbFilterText(hh, y); return y; })); } };
  if (args.length && !args[0].omitted) { const v = args[0]; hSet(h, b, 'text', v.k === 'str' || v.k === 'unknown' ? v : h.str(h.text(v) || '')); b.read(h); b.reset(h); }
  return b;
}
// НастроитьРасшифровку(Построитель, Расшифровка): the settings of another builder, a filter by every value of the details.
function qbDetails(h, rec, args) {
  const [from, details] = args;
  if (!from || !from.held || !from.sourceRec) { if (from && from.k === 'unknown') rec.lose(h); else qbWrong(h, 1); return; }
  hSet(h, rec, 'text', from.state.get('text')); hSet(h, rec, 'source', from.state.get('source')); rec.reset(h);
  hSet(h, rec, 'filled', from.state.get('filled'));
  for (const k of ['picks', 'filters', 'orders', 'dims']) rec.hold(h, from.held(h, k));
  for (const f of from.params.map.values()) rec.params.map.set(qbLow(f.name), { ...f });
  if (details && details.k === 'struct') for (const f of details.map.values()) { const x = QB_FILTERS.method(h, rec.filters, 'добавить', [h.str(f.name)]); if (x) QB_FILTER.method(h, x, 'установить', [h.force(f.value)]); }
}
// The result: undefined — there is nothing to run, null — not known.
function qbRun(h, b, over = null) {
  const src = b.sourceRec();
  if (!src && b.state.get('text').k === 'unknown') return null;
  if (!src && !hStr(b.state.get('text')).trim()) return undefined;
  const lists = b.lists();
  if (!lists) return null;
  if (!src) { const made = qbQuery(h, b); return !made || made.params.some(([, v]) => !v) ? null : h.runQuery(h.str(made.text), h.structOf(made.params.map(([n, v]) => [h.str(n), v]), false)); }
  const rows = src.rows && src.rows.rows();
  if (!rows) return null;
  const params = [], give = (v) => { const n = 'Параметр' + (params.length + 1); params.push([h.str(n), v || { k: 'unknown', text: n }]); return '&' + n; };
  const path = (f) => 'Т.' + f.path, chosen = lists.picks.filter((x, i) => !lists.picks.slice(i + 1).some((y) => qbLow(y.field.path) === qbLow(x.field.path))), out = new Map();
  for (const f of [...lists.dims.map((d) => d.field), ...chosen.map((x) => x.field)]) if (!out.has(qbLow(f.path))) out.set(qbLow(f.path), f);
  const conds = lists.filters.filter((f) => qbOn(f.state.get('использование'))).flatMap((f) => qbCondition(h, f, path(f.field), give) || ['ЛОЖЬ']);
  const totals = qbSourceCols(src).filter((c) => (hStr(c.state.get('итог')) || '').trim() && [...out.values()].some((f) => qbLow(f.path) === qbLow(hStr(c.state.get('имя'))))).map((c) => hStr(c.state.get('итог')));
  const dims = over || lists.dims, by = [...(qbSourceCols(src).some((c) => (hStr(c.state.get('итог')) || '').trim()) ? ['ОБЩИЕ'] : []), ...dims.map((d) => d.field.name + (/^(иерархия|hierarchy)$/.test(qbKind(d.state.get('тип'))) ? ' ИЕРАРХИЯ' : ''))];
  const text = 'ВЫБРАТЬ ' + [...out.values()].map((f) => path(f) + ' КАК ' + f.name).join(', ') + ' ИЗ Источник__ КАК Т' + (conds.length ? ' ГДЕ ' + conds.join(' И ') : '')
    + (lists.orders.length ? ' УПОРЯДОЧИТЬ ПО ' + lists.orders.map((o) => path(o.field) + (/^(убыв|desc)$/.test(qbKind(o.state.get('направление'))) ? ' УБЫВ' : '')).join(', ') : '') + (by.length ? ' ИТОГИ ' + totals.join(', ') + ' ПО ' + by.join(', ') : '');
  return h.runQuery(h.str(text), h.structOf(params, false), new Map([['источник__', h.tempTable(src.rows.names, rows, src.rows.types)]]));
}

// ---------- the report ----------
// What the columns of a report are: the dimensions, what is shown beside them, the resources.
function qbPlan(h, b) { b.opening = true; try { return qbPlanOf(h, b); } finally { b.opening = false; } }
function qbPlanOf(h, b) {
  const lists = b.lists(), src = b.sourceRec();
  if (!lists) return null;
  const opt = (k) => b.state.get('o:' + k), totals = new Set();
  if (src) for (const c of qbSourceCols(src)) { if ((hStr(c.state.get('итог')) || '').trim()) totals.add(qbLow(hStr(c.state.get('имя')))); }
  else { const r = b.read(h), q = r.model.queries[r.last] && qbTail(r.model.queries[r.last]); if (q && q.totals) for (const f of q.totals.fields) { const name = f.alias || (qbParts(f.expression) || qbParts(f.expression.expression) || []).slice(-1)[0]; if (name) totals.add(qbLow(name)); } }
  const row = lists.rows, across = lists.across, dims = [...row, ...across], isDim = (x) => dims.some((d) => qbLow(d.field.path) === qbLow(x.field.path)), exprOf = (f) => { const u = f.root.uses.find((y) => y.role === 'main') || f.root.uses[0], p = u && qbParts(qbDeep(u.expr, f.rest)); return p && p.map(qbLow); };
  // An attribute of a dimension: by its path or by the expressions of both (Т.Ссылка and Т.Код are of one catalog).
  const ofDim = (x) => dims.find((d) => { if (qbLow(x.field.path).startsWith(qbLow(d.field.path) + '.')) return true; const own = !src && exprOf(x.field), at = !src && exprOf(d.field); if (!own || !at) return false; const base = at[at.length - 1] === 'ссылка' ? at.slice(0, -1) : at; return own.length > base.length && base.every((p, i) => own[i] === p) && (base.length > 1 || base !== at); });
  const shown = [], seen = new Set();
  const plain = (x) => { const td = x.field.rest.length ? x.field.td : src ? x.field.root.td : qbTypeOf(h, b, x.field.root), num = td && td.types.length === 1 && td.types[0] === 'Число' ? (td.q && td.q.num) || {} : null; return { name: hStr(x.state.get('имя')), title: hStr(x.state.get('представление')), number: !!num, digits: num && num.digits || 0, frac: num && num.frac || 0, l: qbLow(x.field.path) }; };
  for (const x of (src || b.filled() || b.read(h).picks ? lists.picks : b.read(h).main.map((n) => qbMake(h, 'Поле', QB_PICK, qbField(h, b, n), [], null, {})))) { if (isDim(x) || seen.has(qbLow(x.field.path))) continue; seen.add(qbLow(x.field.path)); shown.push({ ...plain(x), name: x.field.rest.length ? hStr(x.state.get('имя')) : x.field.name, resource: totals.has(qbLow(x.field.name)), ofDim: !!ofDim(x) }); }
  const text = b.sourceRec() ? null : b.read(h), overall = src ? totals.size > 0 : !!text.overall, grouped = dims.length > 0 || totals.size > 0;
  const resources = grouped ? shown.filter((x) => x.resource) : [], beside = grouped ? shown.filter((x) => !x.resource) : shown;
  const details = qbOn(opt('автодетальныезаписи')) ? !dims.length || beside.some((x) => !x.ofDim) : qbOn(opt('выводитьдетальныезаписи'));
  const dim = (d) => ({ name: d.field.name, title: hStr(d.state.get('представление')), item: d, hier: /^(иерархия|hierarchy|толькоиерархия|hierarchyonly)$/.test(qbKind(d.state.get('тип'))) });
  return { rows: row.map(dim), across: across.map(dim), beside, resources, details, overall, opt, sep: (k) => qbKind(opt(k)) };
}
// A document put together cell by cell.
const QB_LINE = 'ТипЛинииЯчейкиТабличногоДокумента.Сплошная';
function qbCell(h, doc, [r1, c1, r2 = r1, c2 = c1], props) {
  const area = doc.host.method(h, doc, 'область', [r1, c1, r2, c2].map((n) => h.num(n)));
  // The text of joined cells is that of the first.
  if ((r2 > r1 || c2 > c1) && ('текст' in props || 'параметр' in props)) area.area = { ...area.area, merged: true };
  for (const [k, v] of Object.entries(props)) area.host.set(h, area, k, v, k);
  return area;
}
function qbTemplate(h, b) {
  const plan = qbPlan(h, b), doc = newTabDoc(h);
  if (!plan) { hSet(h, doc, 'lost', hostRaw(true)); return doc; }
  const { rows, across, beside, resources, details, opt } = plan, line = () => h.look('Линия', [qbEnum(QB_LINE), h.num(1)]), font = (size) => h.look('Шрифт', [h.str('Arial'), h.num(size), h.bool(true)]);
  const place = (k) => qbEnum('ТипРазмещенияТекстаТабличногоДокумента.' + k), top = qbEnum('ВертикальноеПоложение.Верх'), fill = (k) => qbEnum('ТипЗаполненияОбластиТабличногоДокумента.' + k);
  const head = { 'размещениетекста': place('Обрезать'), 'вертикальноеположение': top };
  const box = (at, text) => { const l = line(); qbCell(h, doc, at, { 'текст': h.str(text), 'шрифт': font(8), 'границаслева': l, 'границасверху': l, 'границасправа': l, 'границаснизу': l, ...head }); };
  const value = (at, name, { bold = false, indent = 0 } = {}) => qbCell(h, doc, at, { 'заполнение': fill('Параметр'), 'параметр': h.str(name), 'размещениетекста': place('Переносить'), 'вертикальноеположение': top, ...(indent ? { 'автоотступ': h.num(indent) } : {}), ...(bold ? { 'шрифт': font(8) } : {}) });
  const pattern = (at, text, { bold = false, indent = 0 } = {}) => qbCell(h, doc, at, { 'текст': h.str(text), 'заполнение': fill('Шаблон'), 'размещениетекста': place('Переносить'), 'вертикальноеположение': top, ...(indent ? { 'автоотступ': h.num(indent) } : {}), ...(bold ? { 'шрифт': font(8) } : {}) });
  const number = (at, x, { bold = false, detail = false } = {}) => qbCell(h, doc, at, { 'заполнение': fill('Параметр'), 'параметр': h.str(x.name), 'размещениетекста': place('Забивать'), 'вертикальноеположение': top, ...(x.frac ? { 'формат': h.str((detail && x.digits ? 'ЧЦ=' + x.digits + '; ' : '') + 'ЧДЦ=' + x.frac) } : {}), ...(bold ? { 'шрифт': font(8) } : {}) });
  const name = (r1, c1, r2, c2, n) => qbCell(h, doc, [r1, c1, r2, c2], { 'имя': h.str(n) });
  const totalText = (at, t) => qbCell(h, doc, at, { ...(t ? { 'текст': h.str(t) } : {}), 'шрифт': font(8), 'вертикальноеположение': top });
  const together = /^(вместе|together)$/.test(plan.sep('размещениеизмеренийвстроках')) && rows.length > 1, only = /^(отдельноитольковитогах|separatelyandintotalsonly)$/.test(plan.sep('размещениеизмеренийвстроках'));
  const dimCols = together ? 1 : rows.length, foot = plan.sep('размещениеитоговвстроках'), footer = /подвал|footer/.test(foot), noHeader = /^(подвал|footer|толькоподвал|footeronly)$/.test(foot), detailed = /^(расшифровка|details)$/.test(plan.sep('заполнениерасшифровки'));
  // The heading of the report.
  const attrs = plan.sep(across.length ? 'размещениереквизитовизмеренийвстроках' : 'размещениереквизитовизмеренийвстроках'), joined = !across.length && beside.length && rows.length ? (/^(вместе|together)$/.test(attrs) ? 'one' : /^(вместесизмерениями|withdimensions)$/.test(attrs) ? 'dims' : '') : '';
  const extra = across.length ? [] : joined === 'dims' ? [] : joined === 'one' ? [{ list: beside }] : beside.map((x) => ({ list: [x] }));
  const wide = across.length ? 1 + Math.max(dimCols, 1) + Math.max(resources.length, 1) * (across.length + 1) : 1 + dimCols + extra.length + resources.length;
  qbCell(h, doc, [1, 0, 3, 0], { 'имя': h.str('Заголовок') });
  for (let c = 1; c <= wide; c++) qbCell(h, doc, [0, c], { 'ширинаколонки': h.num(c === 1 ? 2 : 9) });
  qbCell(h, doc, [2, 2], { 'текст': opt('текстзаголовка'), 'шрифт': font(1) });
  const rowsOf = (from, to) => { qbCell(h, doc, [from, 0, to, 0], { 'высотастроки': h.num(55) }); qbCell(h, doc, [from, 1, to, wide], { 'вертикальноеположение': top }); };
  let r = 4;
  const putDim = (at, i, bold) => {
    const d = rows[i], indent = (c) => (c === 0 ? 3 : 0);
    if (joined === 'dims' && i === rows.length - 1) { pattern([at, 2], ['[' + d.name + ']', ...beside.map((x) => '[' + x.name + ']')].join(', '), { bold, indent: 3 }); return; }
    if (together) { value([at, 2], d.name, { bold, indent: 3 }); return; }
    rows.slice(0, i + 1).forEach((x, c) => { if (c === i || !only) { value([at, 2 + c], x.name, { bold: bold && c === i, indent: indent(c) }); if (c === i && detailed) qbCell(h, doc, [at, 2 + c], { 'параметррасшифровки': h.str('Расшифровка') }); } });
  };
  if (!across.length) {
    rows.forEach((d, i) => { if (!together) box([r, 2 + i], joined === 'dims' && i === rows.length - 1 ? [d.title, ...beside.map((x) => x.title)].join(', ') : d.title); });
    if (together) box([r, 2], rows.map((d) => d.title).join(' /\n'));
    extra.forEach((x, i) => box([r, 2 + dimCols + i], x.list.map((f) => f.title).join(', ')));
    resources.forEach((x, i) => box([r, 2 + dimCols + extra.length + i], x.title));
    name(r, 0, r, 0, 'ШапкаТаблицы'); r++;
    const numbers = (at, more) => resources.forEach((x, i) => number([at, 2 + dimCols + extra.length + i], x, more));
    if (plan.overall) {
      for (let c = 1; c < 2 + dimCols + extra.length; c++) totalText([r, c], c === 2 && dimCols + extra.length ? 'Итог' : '');
      numbers(r, { bold: true });
      name(r, 0, r, 0, 'ОбщиеИтоги'); r++;
    }
    const leaf = rows.length - 1;
    rows.forEach((d, i) => {
      const bold = i < leaf || details, own = (at) => extra.forEach((x, k) => { if (i === leaf && x.list.some((f) => f.ofDim)) { if (x.list.length > 1) pattern([at, 2 + dimCols + k], x.list.map((f) => '[' + f.name + ']').join(', '), { bold }); else if (x.list[0].number) number([at, 2 + dimCols + k], x.list[0], { bold }); else value([at, 2 + dimCols + k], x.list[0].name, { bold }); } });
      if (d.hier) { putDim(r, i, true); numbers(r, { bold: true }); name(r, 0, r, 0, d.name + 'Иерархия'); r++; }
      putDim(r, i, bold); own(r); if (!(noHeader && bold)) numbers(r, { bold }); name(r, 0, r, 0, d.name); r++;
      if (footer && bold) { pattern([r, together ? 2 : 2 + i], '[' + d.name + ']: Итог', { bold: true, indent: i && !together ? 0 : 3 }); numbers(r, { bold: true }); name(r, 0, r, 0, d.name + 'Подвал'); r++; }
    });
    if (rows.length && !together) { if (joined === 'dims') pattern([r, 2], ['[' + rows[leaf].name + ']', ...beside.map((x) => '[' + x.name + ']')].join(', '), { indent: 3 }); else rows.forEach((d, c) => { if (!only) value([r, 2 + c], d.name, { indent: c ? 0 : 3 }); }); }
    extra.forEach((x, k) => { if (x.list.length > 1) pattern([r, 2 + dimCols + k], x.list.map((f) => '[' + f.name + ']').join(', ')); else if (x.list[0].number) number([r, 2 + dimCols + k], x.list[0], { detail: true }); else value([r, 2 + dimCols + k], x.list[0].name); });
    numbers(r, { detail: true });
    name(r, 0, r, 0, 'Детали'); r++;
    for (let c = 2; c <= wide; c++) qbCell(h, doc, [r, c], { 'границасверху': line(), 'вертикальноеположение': top });
    name(r, 0, r, 0, 'ПодвалТаблицы'); r++;
  } else {
    const n = Math.max(resources.length, 1), cols = Math.max(dimCols, 1), apart = !/^(вместе|together)$/.test(plan.sep('размещениеизмеренийвколонках')), levels = apart ? across.length : 1, high = levels + (resources.length > 1 ? 1 : 0), merge = (a) => { if (a[2] > a[0] || a[3] > a[1]) { const x = doc.host.method(h, doc, 'область', a.map((y) => h.num(y))); x.host.method(h, x, 'объединить', []); } };
    for (let c = 0; c < dimCols; c++) { box([r, 2 + c, r + high - 1, 2 + c], together ? rows.map((d) => d.title).join(' /\n') : rows[c].title); merge([r, 2 + c, r + high - 1, 2 + c]); }
    name(r, 1, r + high - 1, 1 + cols, 'ШапкаСтрок');
    const col = (i) => 2 + cols + i * n, titles = (c) => { if (resources.length > 1) resources.forEach((x, k) => qbCell(h, doc, [r + high - 1, c + k], { 'текст': h.str(x.title), 'шрифт': font(8), ...head })); };
    across.forEach((d, i) => {
      for (let up = 0; up <= (apart ? i : 0); up++) { const x = apart ? across[up] : d; value([r + up, col(i), r + up, col(i) + n - 1], x.name, { bold: up === i || !apart ? i < across.length - 1 || details : false }); merge([r + up, col(i), r + up, col(i) + n - 1]); }
      if (apart) for (let up = i + 1; up < levels; up++) merge([r + up, col(i), r + up, col(i) + n - 1]);
      titles(col(i));
      name(r, col(i), r + high - 1, col(i) + n - 1, d.name);
    });
    const end = col(across.length);
    totalText([r, end, r + levels - 1, end + n - 1], 'Итог'); merge([r, end, r + levels - 1, end + n - 1]); titles(end);
    name(r, end, r + high - 1, end + n - 1, 'ЗаголовокИтогаПоСтроке');
    r += high;
    rows.forEach((d, i) => {
      putDim(r, i, i < rows.length - 1 || details);
      name(r, 1, r, 1 + cols, d.name);
      if (!i) { resources.forEach((x, k) => { number([r, col(0) + k], x); number([r, end + k], x, { bold: true }); }); name(r, col(0), r, col(0) + n - 1, 'Ресурсы'); name(r, end, r, end + n - 1, 'РесурсыИтогПоСтроке'); }
      r++;
    });
    totalText([r, 1], ''); totalText([r, 2, r, 1 + cols], 'Итог'); merge([r, 2, r, 1 + cols]);
    resources.forEach((x, k) => { number([r, col(0) + k], x, { bold: true }); number([r, end + k], x, { bold: true }); });
    name(r, 1, r, 1 + cols, 'ЗаголовокИтогаПоКолонке'); name(r, col(0), r, col(0) + n - 1, 'РесурсыИтогПоКолонке'); name(r, end, r, end + n - 1, 'ОбщиеИтоги'); r++;
    for (let c = 2; c < 2 + dimCols; c++) qbCell(h, doc, [r, c], { 'границасверху': line(), 'вертикальноеположение': top });
    name(r, 0, r, 0, 'ПодвалТаблицы'); r++;
  }
  rowsOf(4, r - 1);
  name(r, 0, r, 0, 'Подвал');
  hSet(h, doc, 'h', h.num(r)); hSet(h, doc, 'w', h.num(wide));
  return doc;
}
// The report put into the document: the areas of its template, each with the values of its record.
function qbPut(h, b, doc, result) {
  const plan = qbPlan(h, b), lose = () => hSet(h, doc, 'lost', hostRaw(true));
  if (!plan || result === null || (result && !result.result)) { lose(); return; }
  if (result === undefined) return;
  const own = b.state.get('template'), template = own.k === 'undef' ? qbTemplate(h, b) : own, { opt } = plan;
  if (!tabIs(template)) { lose(); return; }
  // An area of the report: a document given, a name given or the area of this name.
  const area = (given, name) => {
    const v = given && given.k !== 'undef' ? given : null;
    if (v && tabIs(v)) return v;
    const found = template.host.method(h, template, 'область', []) && h.member(template, 'Области'), n = v ? hStr(v) : name;
    return n && found.host.get(h, found, qbLow(n)) ? template.host.method(h, template, 'получитьобласть', [h.str(n)]) : null;
  };
  const rowsNow = () => { const x = doc.state.get('h'); return x && x.k === 'num' ? x.v : 0; };
  const put = (src, row, beside = false) => {
    if (!src) return;
    for (const k of [...src.state.keys()]) if (k.startsWith('p:')) src.state.delete(k);
    if (row) for (const [l, v] of row) src.state.set('p:' + l, v);
    doc.host.method(h, doc, beside ? 'присоединить' : 'вывести', [src]);
  };
  const values = (node) => { const m = new Map(node.row); if (/^(расшифровка|details)$/.test(plan.sep('заполнениерасшифровки')) && node.path && node.path.size) m.set('расшифровка', h.structOf([...node.path].map(([k, v]) => [h.str((plan.rows.concat(plan.across).find((d) => qbLow(d.name) === qbLow(k)) || { name: k }).name), v]), false)); return m; };
  const fold = (from, to, side = 'rows') => { if (to < from) return; const a = doc.host.method(h, doc, 'область', (side === 'rows' ? [from, 0, to, 0] : [0, from, 0, to]).map((n) => h.num(n))); a.host.method(h, a, 'сгруппировать', []); };
  if (qbOn(opt('выводитьзаголовокотчета'))) put(area(opt('макетзаголовкаотчета'), 'Заголовок'));
  const t = result.totals, top = t ? t.roots : null, over = top && top.length === 1 && top[0].type === 'overall' ? top[0] : null, foot = plan.sep('размещениеитоговвстроках');
  const of = (given, name) => { let a; return () => (a === undefined ? (a = area(given, name)) : a); };
  const dims = plan.rows.map((d) => ({ ...d, main: of(d.item.state.get('макет'), d.name), hierArea: of(d.item.state.get('макетиерархии'), d.name + 'Иерархия'), foot: of(d.item.state.get('макетподвала'), d.name + 'Подвал') }));
  if (!plan.across.length) {
    if (qbOn(opt('выводитьшапкутаблицы'))) put(area(opt('макетшапкитаблицы'), 'ШапкаТаблицы'));
    const detail = of(opt('макетдетальныхзаписей'), 'Детали'), leaf = dims.length - 1;
    const walk = (nodes) => {
      for (const n of nodes) {
        if (n.type === 'detail') { if (plan.details) put(detail(), values(n)); continue; }
        const i = dims.findIndex((d) => qbLow(d.name) === qbLow(n.name)), d = dims[i], last = i === leaf && !plan.details && n.type !== 'hier';
        if (!d) { walk(n.children); continue; }
        if (n.type === 'hier') put(d.hierArea() || d.main(), values(n)); else if (last || !/^(толькоподвал|footeronly)$/.test(foot)) put(d.main(), values(n));
        const from = rowsNow() + 1;
        if (!last) walk(n.children);
        fold(from, rowsNow());
        if (!last && n.type !== 'hier' && /подвал|footer/.test(foot)) put(d.foot(), values(n));
      }
    };
    if (t) walk(over ? over.children : top); else for (const row of result.result) put(detail(), row);
    if (over && qbOn(opt('выводитьобщиеитоги'))) put(area(opt('макетобщихитогов'), 'ОбщиеИтоги'), over.row);
    if (qbOn(opt('выводитьподвалтаблицы'))) put(area(opt('макетподвалатаблицы'), 'ПодвалТаблицы'));
  } else {
    const [res, side, bottom, corner] = ['Ресурсы', 'РесурсыИтогПоСтроке', 'РесурсыИтогПоКолонке', 'ОбщиеИтоги'].map((n) => of(null, n)), totals = qbOn(opt('выводитьобщиеитоги')) && !!over;
    // Every column by its values, the first level first.
    const key = (v) => h.orderKey(v), columns = [], find = (node, path) => path.reduce((x, [name, k]) => { const list = x && t.by(x, name); return list ? list.find((y) => key(y.row.get(qbLow(name))) === k) : null; }, node);
    const build = (node, i, path, row) => { for (const n of t.by(node, plan.across[i].name) || []) { const own = [...path, [plan.across[i].name, key(n.row.get(qbLow(plan.across[i].name)))]], c = { path: own, level: i, row: new Map([...row, [qbLow(plan.across[i].name), n.row.get(qbLow(plan.across[i].name))]]) }; columns.push(c); if (i + 1 < plan.across.length) { const at = columns.length; build(n, i + 1, own, c.row); c.inner = columns.length - at; } } };
    build(over, 0, [], new Map());
    const start = rowsNow() + 1;
    put(area(null, 'ШапкаСтрок'));
    for (const c of columns) put(area(null, plan.across[c.level].name), c.row, true);
    if (totals) put(area(null, 'ЗаголовокИтогаПоСтроке'), null, true);
    const first = 2 + Math.max(/^(вместе|together)$/.test(plan.sep('размещениеизмеренийвстроках')) ? 1 : dims.length, 1), n = Math.max(plan.resources.length, 1);
    columns.forEach((c, i) => { if (c.inner) fold(first + (i + 1) * n, first + (i + 1 + c.inner) * n - 1, 'columns'); });
    const line = (node, head) => { put(head, values(node)); for (const c of columns) { const x = find(node, c.path); put(res(), x ? x.row : null, true); } if (totals) put(side(), node.row, true); };
    const walk = (nodes) => { for (const n of nodes) { const d = dims.find((x) => qbLow(x.name) === qbLow(n.name)); if (!d) continue; line(n, n.type === 'hier' ? d.hierArea() || d.main() : d.main()); const from = rowsNow() + 1; walk(n.children); fold(from, rowsNow()); } };
    if (dims.length) walk(over ? over.children : top);
    if (totals) { put(area(null, 'ЗаголовокИтогаПоКолонке')); for (const c of columns) { const x = find(over, c.path); put(bottom(), x ? x.row : null, true); } put(corner(), over.row, true); }
    void start;
  }
  if (qbOn(opt('выводитьподвалотчета'))) put(area(opt('макетподвалаотчета'), 'Подвал'));
}
