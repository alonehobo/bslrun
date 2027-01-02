// The query of a data set as the composer makes it (1C 8.5.4): the fields a report has no use for leave the last query,
// then the temporary tables before it, and with them the optional joins {ЛЕВОЕ СОЕДИНЕНИЕ …} nothing refers to any more.
// The rules are from the queries 1C itself put into its layouts, see bsl-dcs-query.1c.json.

const dqLow = (x) => String(x).toLowerCase();
const dqParts = (q) => [q, ...(q.unions || []).map((u) => u.statement)];
/** Every node of a tree; `into` says whether to go inside one. */
function dqWalk(node, see, into = () => true) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const x of node) dqWalk(x, see, into); return; }
  see(node);
  for (const [key, x] of Object.entries(node)) if (x && typeof x === 'object' && into(key, x)) dqWalk(x, see, into);
}
// The names in an expression: «а.б.в» of a compound one, «б» of a bare one.
function dqNames(node, into) {
  const out = new Set();
  dqWalk(node, (x) => { if (x.type === 'CompoundIdentifier') out.add(x.parts.map(dqLow).join('.')); else if (x.type === 'Identifier') out.add(dqLow(x.name)); }, into);
  return out;
}
const dqMeets = (a, b) => { for (const x of a) if (b.has(x)) return true; return false; };
const dqNameOf = (f) => { const e = f.expression; return f.alias ? dqLow(f.alias) : e && e.type === 'Identifier' ? dqLow(e.name) : e && e.type === 'CompoundIdentifier' ? dqLow(e.parts[e.parts.length - 1]) : ''; };
const dqEvery = (q) => { const out = []; dqWalk(q, (x) => { if (x.type === 'Select') out.push(x); }); return out; };

// The fields of a query left to those wanted, in every part of a union by their places.
function dqFields(q, wanted, fail) {
  const names = q.fields.map(dqNameOf);
  if (names.some((n) => !n || n === '*')) return;
  let keep = names.map((n) => wanted.has(n));
  if (keep.every(Boolean)) return;
  if (!keep.some(Boolean)) keep = keep.map((_, i) => i === 0);
  const gone = new Set(names.filter((_, i) => !keep[i]));
  for (const s of dqParts(q)) {
    if (s.fields.length !== keep.length) fail('объединение с разным числом полей');
    const was = !!(s.groupBy && s.groupBy.length), out = dqNames(s.fields.filter((_, i) => !keep[i]));
    s.fields = s.fields.filter((_, i) => keep[i]);
    const left = dqNames([s.fields, s.having || null]), dropped = (x) => { const n = dqNames(x); return n.size > 0 && dqMeets(n, out) && !dqMeets(n, left); };
    if (was) {
      s.groupBy = s.groupBy.filter((g) => !dropped(g));
      if (!s.groupBy.length) { delete s.groupBy; if (!JSON.stringify(s.fields).includes('"Aggregate"')) fail('группировка запроса только по ненужным полям'); }
    }
    if (s.orderBy) { s.orderBy = s.orderBy.filter((o) => !(o.expression.type === 'Identifier' && gone.has(dqLow(o.expression.name))) && !dropped(o.expression)); if (!s.orderBy.length) delete s.orderBy; }
    if (s.indexBy) { s.indexBy = s.indexBy.filter((i) => !gone.has(dqLow(typeof i === 'string' ? i : dqNameOf({ expression: i })))); if (!s.indexBy.length) delete s.indexBy; }
  }
}

// «Т1 СОЕДИНЕНИЕ Т2 ПО …» in the place of a table.
const dqInner = (x) => (x.source && x.source.type === 'JoinedTable' ? x.source.clauses : []);
// The lists of joins of one statement, those of a joined table included.
function dqJoins(s) {
  const out = [], go = (x) => { if (x.joins) { out.push(x); x.joins.forEach(go); } dqInner(x).forEach(go); };
  (s.from || []).forEach(go);
  return out;
}
const dqAliases = (list) => { const out = []; const go = (j) => { out.push(dqLow(j.alias || (j.source && j.source.name) || '')); (j.joins || []).forEach(go); dqInner(j).forEach(go); }; list.forEach(go); return out; };

/** text — the query with its optional joins written in, wanted — the names of its fields (null — all), optional — the texts of those joins. */
export function dcqPrune(core, text, wanted, optional, fail) {
  const parse = (t) => { try { return core.parseSdbl(t); } catch { return fail('текст запроса набора данных'); } };
  const ast = parse(text), marks = new Map();
  // Which joins are the optional ones: found by what they are.
  const owners = ast.queries.flatMap((q) => dqEvery(q)).flatMap(dqJoins), sames = new Map();
  const blocks = optional.map((t) => parse('ВЫБРАТЬ 1 ИЗ Т__ КАК Т__ ' + t).queries[0].from[0].joins || fail('необязательное соединение {…} в запросе')), keys = blocks.map((x) => JSON.stringify(x));
  blocks.forEach((own, id) => {
    const key = keys[id];
    const at = [];
    for (const o of owners) for (let i = 0; i + own.length <= o.joins.length; i++) if (JSON.stringify(o.joins.slice(i, i + own.length)) === key) at.push(o.joins.slice(i, i + own.length));
    const n = sames.get(key) || 0;
    sames.set(key, n + 1);
    if (!at[n]) fail('необязательное соединение {…} в запросе');
    at[n].forEach((j) => marks.set(j, id));
    if (at.length !== keys.filter((x) => x === key).length) fail('необязательное соединение {…} в запросе');
  });
  const joinsOf = (s) => {
    const lists = dqJoins(s), blocks = new Map();
    for (const o of lists) for (const j of o.joins) if (marks.has(j)) { const id = marks.get(j); if (!blocks.has(id)) blocks.set(id, []); blocks.get(id).push(j); }
    if (!blocks.size) return;
    const inside = new Set([...blocks.values()].flat()), names = (node) => { const out = new Set(); const go = (x) => { if (!x || typeof x !== 'object') return; if (inside.has(x)) return; if (Array.isArray(x)) { x.forEach(go); return; } if (x.type === 'CompoundIdentifier') out.add(dqLow(x.parts[0])); else if (x.type === 'Identifier' && x.name !== '*') out.add('?' + dqLow(x.name)); for (const [k, y] of Object.entries(x)) if (k !== 'params') go(y); }; go(node); return out; };
    const refs = names({ ...s, unions: null }), kept = new Set(), own = new Map([...blocks].map(([id, list]) => [id, dqAliases(list)]));
    for (let more = true; more;) {
      more = false;
      for (const [id, list] of blocks) if (!kept.has(id) && own.get(id).some((a) => refs.has(a))) { kept.add(id); more = true; for (const j of list) { inside.delete(j); for (const n of names(j)) refs.add(n); } }
    }
    if (kept.size === blocks.size) return;
    // A field with no name of a table may be that of a join left out.
    const known = new Set(s.fields.map(dqNameOf));
    if ([...refs].some((n) => n[0] === '?' && !known.has(n.slice(1)))) fail('поле без имени таблицы рядом с необязательным соединением');
    for (const o of lists) { o.joins = o.joins.filter((j) => !marks.has(j) || kept.has(marks.get(j))); if (!o.joins.length) delete o.joins; }
    dqWalk(s, (x) => { const inner = dqInner(x); if (inner.length === 1 && !inner[0].joins) { x.source = inner[0].source; if (inner[0].alias) x.alias = inner[0].alias; } });
  };
  const temps = new Set(ast.queries.filter((q) => q.into).map((q) => dqLow(q.into))), need = new Map(), out = [];
  for (const q of [...ast.queries].reverse()) {
    if (q.type !== 'Select') { out.unshift(q); continue; }
    const last = !out.some((x) => x.type === 'Select');
    if (last) { if (wanted) dqFields(q, wanted, fail); } else if (q.into) {
      const own = need.get(dqLow(q.into));
      need.delete(dqLow(q.into));
      if (!own) continue;
      if (!own.has('*')) dqFields(q, own, fail);
    }
    const all = dqEvery(q);
    all.forEach(joinsOf);
    // What this query takes of the temporary tables.
    const names = dqNames(q);
    dqWalk(q, (x) => {
      const t = x.source && x.source.type === 'Table' && dqLow(x.source.name);
      if (!t || !temps.has(t)) return;
      const a = dqLow(x.alias || x.source.name);
      if (!need.has(t)) need.set(t, new Set());
      for (const n of names) { const dot = n.indexOf('.'); if (dot < 0) need.get(t).add(n); else if (n.slice(0, dot) === a) need.get(t).add(n.slice(dot + 1).split('.')[0]); }
    });
    out.unshift(q);
  }
  const made = new Set(out.filter((q) => q.into).map((q) => dqLow(q.into)));
  ast.queries = out.filter((q) => q.type !== 'DropTable' || made.has(dqLow(q.tableName)) || !temps.has(dqLow(q.tableName)));
  return ast;
}
