// The mocks of a run of the code filled from a base without an agent (check_code run.fill, «Добрать из базы»):
// the code is run, what it lacked (mock-needs.mjs) is read from the base, the answer is added to the mocks, and again
// while the answers add something. Here is every decision of that loop; the host only reads the base and brings the
// state back, so that the loop is one and is checked without 1C (mock-fill.test.mjs):
//   step = fillStep(index, job, { state, answer })
//   step.action: 'read' — read step.needs (step.start: the first mocks by step.link) and call again with the answer;
//                'stop' — step.result is the run over the mocks as they are now, step.report says what was added.
// The state is plain JSON and holds the mocks. What was read is kept in them ($read), the next fill does not read it again.
import { needHolds, MockNeeds } from './mock-needs.mjs';
import { tableKey } from './query-run.mjs';
import { canonRef, mockValue, packMocks, refSpelling, unpackMocks } from './mocks.mjs';

export const FILL_LIMITS = { passes: { value: 12, max: 50 }, seconds: { value: 300, max: 1800 }, rows: { value: 1000, max: 10000 }, depth: { value: 2, max: 5 } };
const FILL_BYTES = 24 * 1024 * 1024;   // check_code reads a file of mocks no larger
const FILL_LEFT = 10;
const FILL_START_RECORDER = /\.00000000-0000-0000-0000-000000000001$/;   // the opening balance data mock writes

/** run.fill checked: { infobase, link, passes, seconds, rows, depth }. */
export function fillOptions(given) {
  if (!given || typeof given !== 'object' || Array.isArray(given)) throw new Error('fill: { infobase, link, passes, seconds, rows, depth }');
  for (const k of Object.keys(given)) if (!FILL_LIMITS[k] && k !== 'infobase' && k !== 'link') throw new Error('fill: нет параметра «' + k + '». Есть: infobase, link, ' + Object.keys(FILL_LIMITS).join(', '));
  const out = { link: given.link || '' };
  if (out.link && !fillLinkRef(out.link)) throw new Error('fill.link: навигационная ссылка e1cib/data/<Вид>.<Имя>?ref=<32 знака>');
  for (const [k, { value, max }] of Object.entries(FILL_LIMITS)) {
    const n = given[k] != null ? given[k] : value;
    if (!Number.isSafeInteger(n) || n < (k === 'depth' ? 0 : 1) || n > max) throw new Error('fill.' + k + ': целое число не больше ' + max);
    out[k] = n;
  }
  return out;
}

/** e1cib/data/Документ.Заказ?ref=<32 hex digits> as the mocks write the reference; null — not a link. */
export function fillLinkRef(link) {
  const m = /^(?:.*#)?e1cib\/data\/([\p{L}]+\.[\p{L}_][\p{L}\d_]*)\?ref=([\da-f]{32})$/iu.exec(String(link).trim());
  if (!m) return null;
  const k = m[2].toLowerCase();
  const text = refSpelling(m[1] + '.' + [k.slice(24), k.slice(20, 24), k.slice(16, 20), k.slice(0, 4), k.slice(4, 16)].join('-'));
  return /^(Справочники|Документы|План|БизнесПроцессы|Задачи)/.test(text) ? text : null;
}

/** The arguments of a run with links of the base as references. */
export function fillArgs(args) {
  return Object.fromEntries(Object.entries(args || {}).map(([k, v]) => [k, (typeof v === 'string' && fillLinkRef(v)) || v]));
}

/** One step. job: { run(mocks, needs) -> the result of the run, mocks: given over the file's, base: the file's, args, fill }. now: ms. */
export function fillStep(job, { state = null, answer = null, now = Date.now() } = {}) {
  if (!state) {
    const o = fillOptions(job.fill), args = Object.values(fillArgs(job.args));
    state = { limits: o, started: now, pass: 0, passes: [], truncated: [], failed: [], mocks: job.base || null,
      root: fillLinkRef(o.link) || args.find((v) => typeof v === 'string' && /^Документы\.[^.]+\.[\da-f-]{36}$/i.test(v)) || '' };
    if (!state.mocks) return { action: 'read', start: true, link: o.link, root: state.root, needs: [], state };
  }
  state.mocks = unpackMocks(state.mocks);
  // Without tables the code is not run over data and asks for none.
  if (!(state.mocks && state.mocks.tables)) state.mocks = { ...state.mocks, tables: {}, emptyTables: true };
  if (answer) fillTake(state, answer, now);
  const needs = new MockNeeds(), result = job.run(state.mocks, needs);
  const given = new Set(Object.keys((job.mocks && job.mocks.tables) || {}).map(tableKey));
  const all = needs.list().filter((n) => !(n.table && given.has(tableKey(n.table))) && !fillOfNothing(n) && !fillKnown(state.mocks, n));
  // Rows whose conditions wait for values asked now are asked when nothing else is: by then they are mostly few.
  const ready = all.filter((n) => !n.wait), fresh = (ready.length ? ready : all).map(({ wait, ...n }) => n);
  // Kept in the file and brought by the host without what the rows have alike.
  const packed = () => ({ ...state, mocks: packMocks(state.mocks) });
  const last = state.passes[state.passes.length - 1];
  const stopped = state.broken ? 'base' : !fresh.length ? (result && result.status === 'failed' ? 'run' : state.cut && result && (result.questions || []).length ? 'size' : 'complete') : state.full ? 'size' : last && !last.start && !last.added ? 'no-progress'
    : state.pass >= state.limits.passes ? 'passes' : now - state.started >= state.limits.seconds * 1000 ? 'time' : '';
  if (!stopped) return { action: 'read', needs: fresh, root: state.root, state: Object.assign(packed(), { asked: fresh }) };
  delete state.asked;
  return { action: 'stop', state: packed(), result, report: fillReport(state, result, stopped, fresh) };
}

const FILL_STOPPED = {
  base: 'база не ответила',
  run: 'выполнение не дошло до конца, причина в его ошибке: о том, что дальше, база не спрошена', complete: 'в базе больше нечего спрашивать', 'no-progress': 'последний проход ничего не добавил', size: 'мок дорос до 24 МБ, часть прочитанного в него не вошла',
  passes: 'исчерпаны проходы (fill.passes)', time: 'исчерпано время (fill.seconds)',
};
function fillNeedText(n) {
  if (n.kind === 'object') return 'объект ' + n.ref;
  if (n.name) return ({ constant: 'константа ', option: 'функциональная опция ', session: 'параметр сеанса ', id: 'идентификатор ' })[n.kind] + n.name;
  const by = [...new Set(n.conds.map((c) => c.f))];
  return n.table + (n.kind === 'slice' ? (n.take === 'last' ? '.СрезПоследних' : '.СрезПервых') : n.kind === 'balance' ? '.Остатки' : '') + (by.length ? ' по ' + by.join(', ') : ' целиком');
}
function fillReport(state, result, stopped, fresh) {
  const questions = (result && result.questions) || [], own = [...questions.filter((q) => q.own), ...questions.filter((q) => !q.own)];
  const left = own.slice(0, FILL_LEFT).map((q) => q.question);
  const more = own.length - left.length + ((result && result.questions_more) || 0);
  return { stopped, reason: state.broken ? FILL_STOPPED.base + ': ' + state.broken : FILL_STOPPED[stopped], passes: state.passes,
    ...(state.truncated.length ? { truncated: state.truncated } : {}), ...(state.failed.length ? { failed: state.failed.slice(0, 20), ...(state.failed.length > 20 ? { failed_more: state.failed.length - 20 } : {}) } : {}),
    ...(stopped !== 'complete' && fresh.length ? { not_read: [...new Set(fresh.map(fillNeedText))].slice(0, 20) } : {}),
    left, ...(more > 0 ? { left_more: more } : {}) };
}

// The rows of an empty reference: there are none.
const fillOfNothing = (n) => (n.conds || []).some((c) => c.op === 'in' && c.f === 'Ссылка' && c.v.length > 0 && c.v.every((x) => x[0] === 'r' && /\.ПустаяСсылка$/.test(x[1])));
// ---------- what was read already ----------
// The host brings the state back with the keys of objects in an order of its own.
const fillAt = (n) => (n.top ? 'top' + n.top + n.order.map((o) => (o.desc ? ' -' : ' ') + o.f).join('') : n.kind === 'rows' ? '' : (n.take || '') + JSON.stringify(n.at ? Object.entries(n.at).sort((a, b) => (a[0] < b[0] ? -1 : 1)) : null));
const FILL_SETS = new WeakMap();
function fillValues(c) {
  let s = FILL_SETS.get(c);
  if (!s) FILL_SETS.set(c, s = new Set(c.v.map((x) => (x[0] === 'r' ? 'r' + canonRef(x[1]) : x.join(':')))));
  return s;
}
// The rows chosen by the condition `old` are all of those by `now`.
function fillWider(old, now) {
  if (old.f.toLowerCase() !== now.f.toLowerCase() || old.op !== now.op) return false;
  if (old.op === 'in' || old.op === 'hier') { const all = fillValues(old); return [...fillValues(now)].every((x) => all.has(x)); }
  if (old.op === 'has') return JSON.stringify(old.v) === JSON.stringify(now.v);
  const [a, b] = [old.v[0], now.v[0]];
  if (a[0] !== b[0]) return false;
  if (old.op === 'pre') return b[1].toLowerCase().startsWith(a[1].toLowerCase());
  const n = a[0] === 'n' ? Number(a[1]) - Number(b[1]) : a[1] === b[1] ? 0 : a[1] < b[1] ? -1 : 1;
  return /^g/.test(old.op) ? n <= 0 : n >= 0;
}
/** Whether the mocks hold the answer to a need already, an empty one too. */
export function fillKnown(mocks, need) {
  const read = mocks.$read;
  if (!read) return false;
  if (need.kind === 'object') return (read.objects || []).includes(canonRef(need.ref));
  if (need.name) return (read.names || []).includes(need.kind + ':' + need.name.toLowerCase());
  const table = tableKey(need.table), at = fillAt(need);
  return (read.rows || []).some((r) => tableKey(r.table) === table && ((r.kind === 'rows' && !r.at) || (r.kind === need.kind && r.at === at)) && r.conds.every((old) => need.conds.some((c) => fillWider(old, c)))
    // Cut rows answer the same question only: a narrower one may ask for those left out.
    && (!r.fields || (!!need.fields && need.fields.every((f) => r.fields.includes(f))))
    && (!r.cut || need.conds.every((c) => r.conds.some((old) => fillWider(c, old)))));
}
function fillRemember(mocks, need, cut, narrow = false) {
  const read = (mocks.$read ||= {});
  const put = (list, x) => { if (!list.includes(x)) list.push(x); };
  if (need.kind === 'object') put(read.objects ||= [], canonRef(need.ref));
  else if (need.name) put(read.names ||= [], need.kind + ':' + need.name.toLowerCase());
  else (read.rows ||= []).push({ table: tableKey(need.table), kind: need.kind, ...(fillAt(need) ? { at: fillAt(need) } : {}), conds: need.conds.map(({ f, op, v }) => ({ f, op, v })), ...(cut ? { cut } : {}), ...(narrow ? { fields: need.fields } : {}) });
  // Some rows of the table have only these fields: the others are not empty, they are not read.
  if (narrow) { const t = tableKey(need.table), some = (read.some ||= {}); some[t] = [...new Set([...(some[t] || []), ...need.fields])].sort(); }
}

// ---------- the answer of the base added to the mocks ----------
// answer: { start, mocks, summary } — the first mocks (data mock); or { tables, keys: { table: [fields of its key] }, constants,
// options, data, identifiers, read: [{ rows, truncated, error }] in the order of the needs, balances, closed }; or
// { failed } — the base did not answer: the loop ends with what there is.
export function fillTake(state, answer, now = 0) {
  const asked = state.asked || [];
  if (answer.failed) { state.broken = String(answer.failed).slice(0, 500); return; }
  if (answer.start) {
    state.mocks = { ...answer.mocks, emptyTables: true, $read: {} };
    const s = answer.summary || {};
    // The records by the way, cut at the limit: the code asks for those it needs.
    for (const t of s.truncated || []) if (/^Регистр/.test(t) && state.mocks.tables) { delete state.mocks.tables[t]; if (s.rows) delete s.rows[t]; }
    s.truncated = (s.truncated || []).filter((t) => !/^Регистр/.test(t));
    for (const t of s.truncated || []) fillCut(state, t, 'при сборе первого мока прочитаны не все строки');
    const tables = fillCounts(s.rows || {});
    state.passes.push({ start: true, added: Object.values(tables).reduce((a, b) => a + b, 0), tables, ...(now ? { seconds: Math.round((now - state.started) / 1000) } : {}) });
    return;
  }
  state.pass++;
  const was = JSON.stringify(state.mocks), mocks = state.mocks, tables = {};
  mocks.emptyTables = true;
  mocks.tables ||= {};
  let added = 0;
  // What does not fit is left out by whole tables, the largest first: the small ones are what the code looks up.
  // Of a large table the rows asked for one by one go first, apart from those a wide condition took with them.
  const sized = [], out = new Set();
  for (const [name, all] of Object.entries(answer.tables || {})) {
    const rows = fillTrim(state, name, all, asked, answer.read || []), size = fillBytes(JSON.stringify(rows));
    const own = size > FILL_BYTES * 0.02 ? fillExact(name, rows, asked, answer.read || []) : new Set();
    const first = rows.filter((r) => own.has(r)), rest = rows.filter((r) => !own.has(r)), part = first.length ? fillBytes(JSON.stringify(first)) : 0;
    if (first.length) sized.push([name, first, part, 0]);
    if (rest.length || !first.length) sized.push([name, rest, size - part, size > FILL_BYTES * 0.02 ? 2 : 1]);
  }
  sized.sort((a, b) => (a[3] === 2) - (b[3] === 2) || a[2] - b[2]);
  let bytes = fillBytes(was);
  for (const [name, rows, size] of sized) {
    if (bytes + size > FILL_BYTES * 0.95) { out.add(tableKey(name)); state.cut = true; fillCut(state, name, 'прочитанные строки не поместились в мок (' + rows.length + ')'); continue; }
    bytes += size;
    const { n, filled } = fillRows(mocks.tables, name, rows, (answer.keys || {})[name]);
    if (n) tables[name] = n;
    added += n + filled;
  }
  for (const c of answer.closed || []) if (!out.has(tableKey(c.table))) fillDropOpening(mocks.tables, c);
  for (const given of answer.balances || []) { const b = { ...(asked[given.need] || {}), ...given }, n = fillBalance(mocks.tables, b); if (n) { tables[b.table] = (tables[b.table] || 0) + n; added += n; fillCut(state, b.table, 'движения свёрнуты в остаток'); } }
  const fields = { constants: null, options: 'options', data: 'data', identifiers: 'identifiers' }, other = {};
  for (const [part, to] of Object.entries(fields)) {
    const at = to ? (mocks[to] ||= {}) : fillConstants(mocks.tables);
    for (const [k, v] of Object.entries(answer[part] || {})) if (!Object.prototype.hasOwnProperty.call(at, k)) { at[k] = v; if (part !== 'identifiers') { added++; other[part] = (other[part] || 0) + 1; } }
  }
  asked.forEach((need, i) => {
    const r = (answer.read || [])[i];
    if (!r) return;                                  // not reached by the host: asked again
    fillRemember(mocks, need, r.truncated || (need.table && out.has(tableKey(need.table))), !!(r.narrow && need.fields));
    if (need.kind === 'object' && r.rows === 0 && /нет в базе/.test(r.error || '') && !(mocks.gone ||= []).includes(need.ref)) { mocks.gone.push(need.ref); added++; }
    if (r.error) fillFailed(state, fillNeedText(need), r.error);
    if (r.truncated) fillCut(state, need.table, 'прочитано строк: ' + r.rows + (need.conds.length ? ', отбор по ' + [...new Set(need.conds.map((c) => c.f))].join(', ') : ', отбора в запросе нет'));
  });
  for (const t of answer.skipped || []) fillFailed(state, t, 'значение в мок не переносится');
  delete state.asked;
  if (fillBytes(JSON.stringify(mocks)) > FILL_BYTES) { state.mocks = JSON.parse(was); state.full = true; }
  state.passes.push({ added: state.full ? 0 : added, asked: asked.length, ...(state.full ? {} : { tables, ...other }), ...(now ? { seconds: Math.round((now - state.started) / 1000) } : {}) });
}
/** A file of the data processor СборМока, { filled: [{ needs, answer }, …] }, over the mocks there are: the answers of the base in
 *  the order they were read. */
export function fillLayer(under, filled) {
  const state = { mocks: structuredClone(unpackMocks(under || {})), started: 0, pass: 0, passes: [], truncated: [], failed: [] };
  for (const p of filled) {
    if (!p || !Array.isArray(p.needs) || !p.answer) throw new Error('filled: ожидается [{ needs, answer }], файл записывает обработка СборМока');
    state.asked = p.needs;
    fillTake(state, p.answer);
    if (state.full) throw new Error('данные не помещаются в мок (' + FILL_BYTES / 1048576 + ' МБ): уменьшите предел строк в обработке СборМока');
  }
  return state.mocks;
}
/** What a run lacks and the mocks do not hold: run(mocks, needs) -> { result, root, needs }. */
export function fillNeeds(mocks, args, run) {
  const job = { fill: {}, args, base: mocks || {}, run }, step = fillStep(job);
  return { root: step.state.root, needs: step.needs || [] };
}
// The rows of a table that needs of few rows chose.
const FILL_EXACT = 100;
function fillExact(name, rows, asked, read, chosen = (r) => r.rows <= FILL_EXACT) {
  const key = tableKey(name), out = new Set(), needs = [];
  asked.forEach((n, i) => {
    if (n.kind === 'object') { const p = canonRef(n.ref).split('.'); if (tableKey(p[0] + '.' + p[1]) === key) needs.push([{ f: 'Ссылка', op: 'in', v: [['r', n.ref]] }]); return; }
    if (n.table && tableKey(n.table) === key && read[i] && chosen(read[i]) && n.conds.some((c) => c.op === 'in' && !c.f.includes('.'))) needs.push(n.conds);
  });
  if (!needs.length) return out;
  for (const r of rows) {
    const row = new Map(Object.entries(r).map(([k, v]) => [k.toLowerCase(), mockValue(v)]));
    if (needs.some((conds) => needHolds(row, conds))) out.add(r);
  }
  return out;
}
// Rows only a read cut short gave are not all there are: a tenth of the mocks is enough for them, the room is for what was asked exactly.
function fillTrim(state, name, rows, asked, read) {
  const key = tableKey(name), room = FILL_BYTES * 0.1;
  if (!asked.some((n, i) => n.table && tableKey(n.table) === key && read[i] && read[i].truncated) || fillBytes(JSON.stringify(rows)) <= room) return rows;
  const whole = fillExact(name, rows, asked, read, (r) => !r.truncated);
  let left = room;
  const kept = rows.filter((r) => whole.has(r) || (left > 0 && (left -= fillBytes(JSON.stringify(r))) > 0));
  if (kept.length < rows.length) fillCut(state, name, 'из прочитанного не до конца в мок взято строк: ' + kept.length + ' из ' + rows.length);
  return kept;
}
const fillBytes = (s) => s.length + (s.match(/[\u0080-\uffff]/g) || []).length + (s.match(/[\u0800-\uffff]/g) || []).length;
function fillCounts(rows) { return Object.fromEntries(Object.entries(rows).filter(([, n]) => n > 0)); }
function fillCut(state, table, note = '') { if (!state.truncated.some((t) => t.table === table && t.note === note)) state.truncated.push({ table, ...(note ? { note } : {}) }); }
function fillFailed(state, what, error) { if (!state.failed.some((t) => t.what === what)) state.failed.push({ what, error: String(error).slice(0, 300) }); }

const fillTable = (tables, name) => { const key = tableKey(name), known = Object.keys(tables).find((k) => tableKey(k) === key); return (tables[known || name] ||= []); };
function fillConstants(tables) { const t = fillTable(tables, 'Константы'); if (!t.length) t.push({}); return t[0]; }
const fillGet = (row, name) => { if (Object.prototype.hasOwnProperty.call(row, name)) return row[name]; const l = name.toLowerCase(), k = Object.keys(row).find((x) => x.toLowerCase() === l); return k === undefined ? undefined : row[k]; };
const fillCell = (v) => (typeof v === 'string' ? (/^[\p{L}]+\.[^. ]+\.[^. ]+$/u.test(v) ? canonRef(v) : v) : JSON.stringify(v === undefined ? null : v));
const fillKeyOf = (row, key) => key.map((k) => fillCell(fillGet(row, k))).join('\u0001');
// A row known by its key keeps its values: they may be the user's. Only the fields it has not are added.
function fillRows(tables, name, rows, key) {
  const to = fillTable(tables, name), fields = key && key.length ? key : null;
  const known = new Map(to.map((r) => [fields ? fillKeyOf(r, fields) : JSON.stringify(r), r]));
  let n = 0, filled = 0;
  for (const r of rows) {
    const k = fields ? fillKeyOf(r, fields) : JSON.stringify(r), own = known.get(k);
    if (!own) { to.push(r); known.set(k, r); n++; continue; }
    let more = 0;
    for (const [f, v] of Object.entries(r)) if (fillGet(own, f) === undefined) { own[f] = v; more = 1; }
    filled += more;
  }
  return { n, filled };
}

// ---------- balances ----------
// All the movements of these sets of dimensions are read: the opening balance made up for them is not needed.
function fillDropOpening(tables, { table, dims, rows }) {
  const to = fillTable(tables, table), all = new Set(rows.map((r) => fillKeyOf(r, dims)));
  const kept = to.filter((r) => !(FILL_START_RECORDER.test(String(fillGet(r, 'Регистратор') || '')) && all.has(fillKeyOf(r, dims))));
  to.splice(0, to.length, ...kept);
}
const fillDate = (v) => String(v || '').replace(/\D/g, '').padEnd(14, '0').slice(0, 14);
const fillIso = (d) => d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) + 'T' + d.slice(8, 10) + ':' + d.slice(10, 12) + ':' + d.slice(12, 14);
function fillBefore(d) {
  const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(8, 10), +d.slice(10, 12), +d.slice(12, 14)) - 1000);
  return t.toISOString().slice(0, 19).replace(/\D/g, '');
}
const fillRound = (n) => Math.round(n * 1e6) / 1e6;
// Too many movements to read: what they come to at the moment asked, less what the mocks have before it, is one record
// for each set of dimensions. Later made-up records are corrected by it, so the balances at their moments stay.
function fillBalance(tables, { table, dims, resources, at, conds = [], rows, recorder }) {
  const to = fillTable(tables, table), edge = at && at.date ? at.date : '', made = edge ? fillBefore(edge) : '39991231000000';
  const sign = (r) => (/Расход$/.test(String(fillGet(r, 'ВидДвижения'))) ? -1 : 1), num = (v) => (typeof v === 'number' ? v : 0);
  const before = (r) => { if (!edge) return true; const d = fillDate(fillGet(r, 'Период')); return d < edge || (d === edge && !!at.open); };
  const keys = new Map();
  const of = (r) => { const k = fillKeyOf(r, dims); if (!keys.has(k)) keys.set(k, { row: r, base: {}, have: {} }); return keys.get(k); };
  for (const r of rows) { const x = of(r); for (const n of resources) x.base[n] = num(fillGet(r, n)); }
  const local = (r) => needHolds(new Map(Object.entries(r).map(([k, v]) => [k.toLowerCase(), mockValue(v)])), conds);
  for (const r of to) {
    if (fillGet(r, 'Активность') === false || !before(r) || (!keys.has(fillKeyOf(r, dims)) && !local(r))) continue;
    const x = of(r);
    for (const n of resources) x.have[n] = (x.have[n] || 0) + sign(r) * num(fillGet(r, n));
  }
  let n = 0;
  for (const [k, x] of keys) {
    const delta = resources.map((f) => fillRound((x.base[f] || 0) - (x.have[f] || 0)));
    if (!delta.some(Boolean)) continue;
    const later = to.filter((r) => FILL_START_RECORDER.test(String(fillGet(r, 'Регистратор') || '')) && fillDate(fillGet(r, 'Период')) > made && fillKeyOf(r, dims) === k).sort((a, b) => (fillDate(fillGet(a, 'Период')) < fillDate(fillGet(b, 'Период')) ? -1 : 1))[0];
    if (later) resources.forEach((f, i) => { later[f] = fillRound(num(fillGet(later, f)) - sign(later) * delta[i]); });
    to.push({ 'Период': fillIso(made), 'Регистратор': recorder, 'НомерСтроки': to.length + 1, 'Активность': true, 'ВидДвижения': 'ВидДвиженияНакопления.Приход',
      ...Object.fromEntries(dims.map((d) => [d, fillGet(x.row, d)])), ...Object.fromEntries(resources.map((f, i) => [f, delta[i]])) });
    n++;
  }
  return n;
}
