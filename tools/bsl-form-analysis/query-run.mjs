// A query of the 1C query language run over tables the caller gives instead of
// a base (check_code run, mocks.tables): as if Запрос.Выполнить() ran on a
// base holding just those rows. The text is parsed by the query builder's
// parser (sdblCore().parseSdbl); its tree is evaluated here: sources with
// their joins, ГДЕ, СГРУППИРОВАТЬ ПО with the aggregates, ИМЕЮЩИЕ, РАЗЛИЧНЫЕ,
// ПЕРВЫЕ, ОБЪЕДИНИТЬ [ВСЕ], УПОРЯДОЧИТЬ ПО, ПОМЕСТИТЬ / УНИЧТОЖИТЬ, nested
// queries, NULL as SQL has it (a comparison with NULL is neither true nor false).
// A table, a field or a parameter the caller did not give is a QueryGap (asked
// for); a construct not evaluated here is QueryUnsupported (the result stays unknown).
// Values are the interpreter's: { k: 'num' | 'str' | 'bool' | 'date' | 'null' | 'undef' | 'mdenum', … }.
// A virtual table (РегистрНакопления.Х.Остатки(&Дата, …)) is taken as given: its parameters are not applied.
// Остатки, Обороты, ОстаткиИОбороты and ОборотыДтКт come as the platform builds them: grouped by the dimensions
// the query reads, resources summed, a row whose resources are all zero left out.
import { canonRef, refSpelling, refTypeOf } from './mocks.mjs';
import { columnPath, isEnglish, presentedPath, queryTableName, russianAttribute } from './bsl-names.mjs';
import { qrFieldNames } from './query-result-types.mjs';
import { needsOfSelect } from './mock-needs.mjs';

export class QueryGap extends Error {
  constructor(kind, name) { super((kind === 'table' ? 'Нет таблицы ' : kind === 'param' ? 'Нет параметра &' : kind === 'order' ? 'Не известен порядок видов ссылок ' : 'Нет поля ') + name); this.kind = kind; this.name = name; }
}
export class QueryUnsupported extends Error {}
// The platform's own error of a query, raised where it is run.
export class QueryFailure extends Error {}
// An operand of a type the operation does not take (checked in 1C 8.5.4: Булево is no number, a number is no string).
const qTakes = (said, kinds, ...values) => { for (const v of values) if (!qIsNull(v) && ['bool', 'num', 'str', 'date', 'undef'].includes(v.k) && !kinds.includes(v.k)) throw new QueryFailure('Неверные параметры "' + said + '"'); };
// «{(строка, колонка)}: текст» with <<?>> before the name after the word; undefined — the place not certain.
function qPlaced(source, words, name, message) {
  return qMarked(source, new RegExp('(?<![\\p{L}\\d_])(?:' + words + ')\\s+(?=' + name + '(?![\\p{L}\\d_]))', 'giu'), message);
}
// The same at the end of the only match of a pattern.
function qMarked(source, pattern, message) {
  const hits = [...String(source || '').matchAll(pattern)];
  return hits.length === 1 ? qAt(source, hits[0].index + hits[0][0].length, message) : undefined;
}
function qAt(source, at, message) {
  const before = source.slice(0, at);
  // The platform shows the line of the place alone, without its indent.
  const from = before.lastIndexOf('\n') + 1, to = source.indexOf('\n', at);
  return '{(' + before.split('\n').length + ', ' + (at - from + 1) + ')}: ' + message + '\n' + before.slice(from).trimStart() + '<<?>>' + source.slice(at, to < 0 ? source.length : to).trimEnd();
}

// What 1C says of a text the parser refused (8.5.4); null — the refusal has no known words there.
export function queryTextError(source, e) {
  if (!e || !e.sdblParse || !(e.sdblLine > 0)) return null;
  const text = String(source), lines = text.split('\n');
  const at = lines.slice(0, e.sdblLine - 1).reduce((n, l) => n + l.length + 1, 0) + e.sdblColumn - 1;
  // A character the language has not takes what follows it, up to a space, a comma or a bracket.
  const odd = /^[:#$@!?~`^%\\][^\s,()]*/.exec(text.slice(at)), token = odd ? odd[0] : text.slice(at, at + (e.sdblLength || 0)), head = String(e.message).split('. Получено')[0], syntax = 'Синтаксическая ошибка' + (token ? ' "' + token + '"' : '');
  const word = (/([\p{L}]+)\s*$/u.exec(text.slice(0, at)) || [])[1] || '';
  const said = /^Ожидается ВЫБРАТЬ|ожидается ВЫБРАТЬ$/.test(head) ? 'Ожидается выражение "ВЫБРАТЬ"'
    : /СОЕДИНЕНИ/i.test(head) || (/ожидается ПО$|^Ожидается ПО/i.test(head) && !/^(СГРУППИРОВАТЬ|УПОРЯДОЧИТЬ|GROUP|ORDER)$/i.test(word)) ? (token ? null : 'Ожидается имя таблицы')
    : /ожидается ПО$|^Ожидается ПО(?![\p{L}])/iu.test(head) ? 'Ожидается выражение "ПО"'
    : /КОНЕЦ/.test(head) && !token ? 'Ожидается выражение "КОНЕЦ"'
    : /^Лишняя закрывающая скобка/.test(head) ? syntax
    : /^Не закрыта скобка/.test(head) && !/[^\s]/.test(text.slice(at + 1).replace(/^[^)]*$/, '')) ? 'Ожидается выражение ")"'
    : /^Ожидается имя таблицы/.test(head) ? (token ? null : 'Неверное присоединение')
    : /^Ожидается (имя|псевдоним)/.test(head) ? (/^(ПОМЕСТИТЬ|УНИЧТОЖИТЬ|INTO|DROP)$/i.test(word) ? syntax : token ? null : 'Ожидается имя')
    : /^(Ожидается выражение|Синтаксическая ошибка|Ожидается запятая)/.test(head) ? syntax : null;
  return said && qAt(text, /^Не закрыта скобка/.test(head) ? text.length : at, said);
}

// A word of the language after КАК is no name (the same list in 1C 8.3.27 and 8.5.4).
const Q_RESERVED = /(?<![\p{L}\d_.&])(?:КАК|AS)\s+(?=(?:В|Из|Как|По|И|Не|Или|Есть|Где|Для|Первые|Выбор|Когда|Иначе|Тогда|Между|Подобно|Общие|Поместить|Автоупорядочивание|Возр|Убыв|Различные|Разрешенные|Внутреннее|Периодами|Только|Спецсимвол|Выразить|Null|Истина|Ложь|Неопределено|In|As|By|On|And|Is|Of|Top|Or|Not|From|Where|Case|When|Then|Else|Between|Like|Into|Autoorder|Asc|Desc|Distinct|Allowed|Inner|Overall|Only|Periods|Escape|Cast|For|True|False|Undefined)(?![\p{L}\d_]))/iu;
export function queryReservedName(source) {
  const text = String(source), m = Q_RESERVED.exec(text.replace(/"(?:[^"]|"")*"|\/\/[^\n]*/g, (x) => x.replace(/[^\n]/g, ' ')));
  return m ? qAt(text, m.index + m[0].length, 'Ожидается имя') : null;
}

// The first table of the configuration that is not there: «Таблица не найдена». exists(name) -> false when it is known so.
export function queryTableMissing(source, ast, exists) {
  let first = null;
  const walk = (x) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (x.type === 'Table' && typeof x.name === 'string' && !exists(x.name)) {
      const at = String(source).toLowerCase().indexOf(x.name.toLowerCase());
      if (at >= 0 && (!first || at < first.at)) first = { at, name: x.name };
    }
    for (const v of Object.values(x)) walk(v);
  };
  walk(ast.queries);
  return first && qAt(source, first.at, 'Таблица не найдена "' + first.name + '"');
}

// A parameter that is no value of a query — an object of the base, a collection — is refused before the rows are read,
// where the text compares it, selects it or takes it into В (); one the text does not use is not looked at.
const Q_COMPARES = new Set(['=', '<>', '!=', '<', '>', '<=', '>=']);
const qObject = (v) => !!v && ((v.k === 'rec' && !!v.db) || v.k === 'struct' || v.k === 'array');
function qCheckParameters(q, env) {
  const object = (e, list) => {
    if (!e || e.type !== 'Parameter') return false;
    const v = env.param(String(e.name));
    return list && v && v.k === 'array' ? v.items.some((x) => x && x.k === 'rec' && !!x.db) : qObject(v);
  };
  // The first of them in the text is told of.
  let first = null;
  const refuse = (e, pattern, message) => {
    const hit = new RegExp(pattern.replace('NAME', '&' + e.name + '(?![\\p{L}\\d_])'), 'iu').exec(String(env.source || '')), at = hit ? hit.index + hit[0].length : Infinity;
    if (!first || at < first.at) first = { at, message: hit ? qAt(env.source, at, message) : message };
  };
  const walk = (x) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (x.type === 'BinaryOp' && Q_COMPARES.has(x.operator)) {
      const right = object(x.right), e = right ? x.right : object(x.left) ? x.left : null;
      const message = 'Неверные параметры в операции сравнения. Нельзя сравнивать поля\n неограниченной длины и поля несовместимых типов.';
      if (e) refuse(e, right ? '(?=' + x.operator + '\\s*NAME)' : '(?<=NAME\\s*)(?=' + x.operator + ')', message);
    }
    if (x.type === 'In' && Array.isArray(x.values)) for (const e of x.values) if (object(e, true)) refuse(e, '(?=NAME)', 'Неверные параметры');
    if (x.type === 'Select') for (const f of x.fields || []) if (object(f.expression)) refuse(f.expression, '(?=NAME)', 'Неверные параметры');
    for (const v of Object.values(x)) walk(v);
  };
  walk(q);
  if (first) throw new QueryFailure(first.message);
}

const Q_NULL = { k: 'null' };
const Q_ZERO = { k: 'num', v: 0 };
const Q_TYPES = { 'число': 'Число', number: 'Число', 'строка': 'Строка', string: 'Строка', 'булево': 'Булево', boolean: 'Булево', 'дата': 'Дата', date: 'Дата' };
// Functions of floating point give 15 significant digits.
function qMath(x, name) { if (!Number.isFinite(x)) throw new QueryUnsupported(name + ' вне области значений'); return qNum(Number(x.toPrecision(15))); }
// Strings as the base orders them: Latin before Cyrillic, without regard to case.
const Q_ORDER = new Intl.Collator('en', { sensitivity: 'accent' });
const Q_LOW = Symbol('names in lower case');
const qLow = (parts) => (parts[Q_LOW] ||= parts.map((x) => x.toLowerCase()));
const Q_REF_ROWS = new WeakMap(); // a table's rows -> { map: reference -> its row, size }
const qNum = (v) => ({ k: 'num', v: Number.isInteger(v) ? v : Number(v.toPrecision(15)) });
const qStr = (v) => ({ k: 'str', v });
const qBool = (v) => ({ k: 'bool', v });
export const qIsNull = (v) => !v || v.k === 'null';
// A table: { columns: [name], rows: [Map lname -> value] }.
export const qTable = (columns, rows) => ({ columns, rows });

// The tables of a data set: { "Документ.Заказ": [{ Поле: value }] } -> Map canonical name -> table.
// value: the data set's value as the interpreter takes it (mocks.mjs mockValue).
// A value of an enumeration of the platform (ВидДвиженияНакопления.Приход) in a table is as ЗНАЧЕНИЕ() of a query gives it, in the code — as the code has it.
export const ofTable = (v) => (v && v.k === 'mdenum' && /^[^.]+\.[^.]+$/.test(v.text) ? { k: 'enum', text: v.text } : v);
export const toTable = (v) => (v && v.k === 'enum' && !v.mock && /^[\p{L}]+\.[\p{L}\d]+$/u.test(v.text) ? { k: 'mdenum', text: v.text } : v);

export function mockTables(given, value) {
  const out = new Map();
  for (const [name, rows] of Object.entries(given || {})) {
    if (!Array.isArray(rows)) continue;
    const columns = [];
    const seen = new Set();
    const list = rows.map((r) => {
      const row = new Map();
      for (const [k, v] of Object.entries(r || {})) {
        if (!seen.has(k.toLowerCase())) { seen.add(k.toLowerCase()); columns.push(k); }
        row.set(k.toLowerCase(), typeof v === 'string' && /^(ВидДвиженияНакопления|ВидДвиженияБухгалтерии|ВидСчета)\.[\p{L}\d]+$/u.test(v) ? { k: 'mdenum', text: v } : value(v));
      }
      return row;
    });
    out.set(tableKey(queryTableName(name)), qTable(columns, list));
  }
  return out;
}

// Справочник.X, Справочники.X and Catalog.X are one table; a virtual table keeps its suffix.
export function tableKey(name) { return canonRef(String(name).replace(/\s+/g, '')); }

// ast: parseSdbl's { queries }. env: { param(name) -> value | undefined, table(key) -> table | undefined,
// generator (query-gen.mjs TableGenerator: tables made up where none is given; optional),
// temp (Map lname -> table, kept between packages of one МенеджерВременныхТаблиц),
// attribute(ref, field) -> value | undefined (an object's attribute from the data set) }.
// -> [table | null] — a result of each query of the package (null: УНИЧТОЖИТЬ).
// УПОРЯДОЧИТЬ ПО Товары.НомерСтроки over a nested table orders the rows of that table, not of the result (checked in 1C 8.3.27).
function qNestedOrder(q, fields) {
  const by = new Map(), rest = [];
  for (const it of q.orderBy) {
    const p = it.expression.type === 'CompoundIdentifier' && it.expression.parts.length > 1 ? it.expression.parts : null, l = p && p[p.length - 2].toLowerCase();
    const f = p && fields.find((x) => x.expression.type === 'TableProjection' && (x.name.toLowerCase() === l || (x.expression.expression.parts || []).at(-1)?.toLowerCase() === l));
    if (f) by.set(f, [...(by.get(f) || []), { ...it, expression: { type: 'CompoundIdentifier', parts: [f.expression.expression.parts.at(-1), p[p.length - 1]] } }]); else rest.push(it);
  }
  return by.size ? { q: { ...q, orderBy: rest.length ? rest : null }, fields: fields.map((f) => (by.has(f) ? { ...f, expression: { ...f.expression, orderBy: by.get(f) } } : f)) } : { q, fields };
}
export function runQueryPackage(ast, env) {
  if (env.generator) env.generator.prepare(ast, (name) => env.param(name));
  const run = new qQueryRun(env);
  // A single query puts its table nowhere (checked in 1C 8.3.27); a package has a manager of its own.
  if (env.ownTemp && ast.queries.length === 1 && ast.queries[0].into) throw new QueryFailure('Не установлен менеджер временных таблиц');
  return ast.queries.map((q) => {
    const noTable = (words, name, message) => {
      // Tables of a manager given from outside may be there.
      const text = env.ownTemp ? qPlaced(env.source, words, name, message + ' "' + name + '"') : undefined;
      if (text) throw new QueryFailure(text);
      throw new QueryUnsupported(message + ' ' + name);
    };
    if (q.type === 'DropTable') {
      if (!env.temp.delete(String(q.tableName).toLowerCase())) noTable('УНИЧТОЖИТЬ|DROP', q.tableName, 'Временная таблица не существует');
      return null;
    }
    if (q.type !== 'Select') throw new QueryUnsupported('Вид запроса ' + q.type);
    qCheckParameters(q, env);
    run.gaps = env.needs ? [] : null;
    let result;
    try { result = run.select(q); } catch (e) { throw run.gaps && run.gaps.length ? run.gaps[0] : e; }
    if (run.gaps && run.gaps.length) throw run.gaps[0];
    if (q.into) {
      const key = String(q.into).toLowerCase();
      const was = q.append ? env.temp.get(key) : null;
      if (q.append && !was) noTable('ДОБАВИТЬ|ADD', q.into, 'Временная таблица не существует');
      if (was && was.columns.length !== result.columns.length) noTable('ДОБАВИТЬ|ADD', q.into, 'Не заполнены все поля временной таблицы');
      // ДОБАВИТЬ: by the places of the fields, not by their names; the unique indexes of the table hold for the rows added.
      const table = was ? qTable(was.columns, [...was.rows, ...result.rows.map((r) => { const own = [...r.values()]; return new Map(was.columns.map((c, i) => [c.toLowerCase(), own[i]])); })]) : { ...result };
      table.unique = was ? was.unique : qUniqueSets(q);
      for (const set of table.unique) qCheckUnique(table, set);
      table.shownName = String(q.into);
      env.temp.set(key, table);
      if (env.inner) return table;
      return { ...qTable(['Количество'], [new Map([['количество', qNum(result.rows.length)]])]), placed: true };
    }
    return result;
  });
}

class qQueryRun {
  constructor(env) { this.env = env; this.gaps = null; }
  // An attribute of an object not given throws at once here: the caller looks whether it is known.
  known(fn) { const was = this.gaps; this.gaps = null; try { return fn(); } finally { this.gaps = was; } }

  // A source: rows of its alias, { alias, columns, rows }. reads: what the ВЫБРАТЬ reads of its sources (qReads).
  source(clause, reads) {
    const src = clause.source;
    let table;
    if (src.type === 'Subquery') table = (this.ready && this.ready.get(src)) || this.select(src.query);
    else if (src.type === 'GivenRows') { const all = this.tableOf(src.name); table = { ...all, rows: src.rows }; }
    else if (src.type === 'Table') table = this.virtualOf(src, clause.alias, reads) || this.tableOf(src.name);
    else throw new QueryUnsupported('Источник ' + src.type);
    // Without КАК: Справочник.Х is Х, РегистрНакопления.Х.Остатки is ХОстатки.
    const alias = qAliasOf(clause);
    if (reads && src.type === 'Table' && qGroupedVirtual(src.name)) table = this.groupedVirtual(table, alias, reads, src.name, (src.params || []).some((p) => p && p.type === 'Identifier' && /^(авто|auto)$/i.test(p.name)));
    return { alias, name: src.type === 'Table' || src.type === 'GivenRows' ? src.name : alias, columns: table.columns, rows: table.rows, table };
  }

  // Остатки, Обороты, ОстаткиИОбороты as the platform gives them: grouped by the dimensions the query reads
  // (another dimension of the rows is summed away), a row whose resources are all zero left out.
  groupedVirtual(table, alias, reads, name, auto = false) {
    const own = reads.byAlias.get(alias);
    const all = reads.unknown || own === '*' || reads.loose.has('*');
    const names = new Map(own && own !== '*' ? own : []);
    // A field without a source is this one's when it is the only source; else when it holds the field.
    for (const [k, v] of reads.loose) {
      if (k === '*' || k === alias || reads.outputs.has(k)) continue;
      if (reads.single || table.columns.some((c) => c.toLowerCase() === k)) names.set(k, v);
    }
    // A made-up table makes its columns when they are read: those the query reads are made before the rows are summed.
    if (table.generated && !all) for (const name of names.values()) this.env.generator.addColumn(table, name);
    // A resource holds numbers; a value it does not have (Неопределено of a made-up row) counts as NULL.
    const resource = (c) => Q_VT_RESOURCE.test(c) && table.rows.every((r) => { const v = r.get(c.toLowerCase()); return qIsNull(v) || v.k === 'num' || v.k === 'undef'; });
    const resources = table.columns.filter(resource);
    // With a periodicity the table keeps its periods (Период, Регистратор…) whether the query reads them or not; with АВТО — those read.
    const dims = table.columns.filter((c) => !resource(c) && (all || names.has(c.toLowerCase()) || (!auto && Q_VT_PERIOD.test(c))));
    const groups = new Map();
    const touched = new Set();
    // An accounting balance in Дт and Кт (СуммаОстатокДт, СуммаКонечныйРазвернутыйОстатокКт) is the balance of the row
    // as the query groups it: the Дт less the Кт of its rows, on the side of its sign. An active account's row
    // (a negative Дт, never a Кт) keeps it in Дт, a passive one's in Кт.
    const sides = qAccountingRegister(name) ? resources.filter((c) => Q_VT_BALANCE_DR.test(c))
      .map((dr) => [dr.toLowerCase(), resources.find((c) => c.toLowerCase() === dr.toLowerCase().replace(/(дт|dr)$/, (m) => (m === 'дт' ? 'кт' : 'cr')))])
      .filter(([, cr]) => cr).map(([dr, cr]) => [dr, cr.toLowerCase()]) : [];
    const kinds = new Map();
    let place = 0;
    for (const r of table.rows) {
      // Rows computed by periods are apart already: two of them may look the same (the balances at both ends).
      const key = table.periods ? place++ : dims.map((c) => qValueKey(r.get(c.toLowerCase()) || Q_NULL)).join('\u0001');
      let g = groups.get(key);
      if (!g) {
        g = new Map(dims.map((c) => [c.toLowerCase(), r.get(c.toLowerCase()) || Q_NULL]));
        for (const c of resources) g.set(c.toLowerCase(), Q_NULL);
        groups.set(key, g);
        if (sides.length) kinds.set(g, sides.map(() => ({ dr: false, cr: false, negDr: false, negCr: false })));
      }
      for (const c of resources) {
        const v = r.get(c.toLowerCase());
        if (qIsNull(v) || v.k !== 'num') continue;
        if (v.v !== 0 && Q_VT_TURNOVER.test(c)) touched.add(g);
        const sum = g.get(c.toLowerCase());
        g.set(c.toLowerCase(), qNum(qAdd(qIsNull(sum) ? 0 : sum.v, v.v)));
      }
      sides.forEach(([dr, cr], i) => {
        const k = kinds.get(g)[i], d = r.get(dr), c = r.get(cr);
        if (!qIsNull(d) && d.k === 'num' && d.v !== 0) { k.dr = true; if (d.v < 0) k.negDr = true; }
        if (!qIsNull(c) && c.k === 'num' && c.v !== 0) { k.cr = true; if (c.v < 0) k.negCr = true; }
      });
    }
    for (const [g, list] of kinds) sides.forEach(([dr, cr], i) => {
      const d = g.get(dr), c = g.get(cr);
      if (qIsNull(d) && qIsNull(c)) return;
      const net = qAdd(qIsNull(d) ? 0 : d.v, -(qIsNull(c) ? 0 : c.v)), k = list[i];
      const active = k.negDr && !k.cr, passive = k.negCr && !k.dr;
      g.set(dr, qNum(passive ? 0 : active ? net : Math.max(net, 0)));
      g.set(cr, qNum(active ? 0 : passive ? -net : Math.max(-net, 0)));
    });
    // ОборотыДтКт summed: a side without an account (off-balance) moves zero, not NULL (БП 2, 2026-12-30).
    if (!all && /(оборотыдткт|drcrturnovers)$/i.test(name)) for (const g of groups.values()) for (const c of resources) if (qIsNull(g.get(c.toLowerCase()))) g.set(c.toLowerCase(), Q_ZERO);
    if (!table.periods) this.runningBalances(table, dims, resources, groups);
    // Without a dimension it is one row of totals, zero or NULL ones too (an aggregate without СГРУППИРОВАТЬ).
    if (!dims.length) {
      if (!groups.size) groups.set('', new Map(resources.map((c) => [c.toLowerCase(), Q_NULL])));
      return qTable(resources, [...groups.values()]);
    }
    // Which rows are there, as the AT base showed it (2026-11-28; 34 queries against the platform):
    // - balances only or turnovers only read: a row is left out when the resources read are all zero;
    // - both, no periodicity: the resources read and the КонечныйОстаток of their resources decide;
    // - both, with a periodicity: every form of the resources read decides;
    // - with a periodicity a balance read alone does not leave a row out (a row of a period is its movement);
    // - none read: every resource decides.
    const periodic = dims.some((c) => Q_VT_PERIOD.test(c));
    let read = all ? resources : resources.filter((c) => names.has(c.toLowerCase()));
    const mixed = read.some((c) => Q_VT_TURNOVER.test(c)) && read.some((c) => !Q_VT_TURNOVER.test(c));
    const base = (c) => c.replace(Q_VT_FORM, '').toLowerCase();
    if (mixed && periodic) { const bases = new Set(read.map(base)); read = resources.filter((c) => bases.has(base(c))); }
    else {
      if (periodic) read = read.filter((c) => Q_VT_TURNOVER.test(c));
      // Each form read decides for each resource read: КОтборуПриход beside ОтобраноКонечныйОстаток keeps the rows
      // where ОтобраноПриход is not zero (УТ 11, 48 queries, 2026-12-30); so does the КонечныйОстаток of the resources read.
      const formOf = (c) => c.toLowerCase().slice(base(c).length);
      const bases = new Set(read.map(base)), forms = new Set([...read.map(formOf), ...(mixed ? ['конечныйостаток', 'closingbalance'] : [])]);
      read = resources.filter((c) => bases.has(base(c)) && forms.has(formOf(c)));
    }
    const checked = read.length ? read : resources;
    // A document that moved only resources the query does not read, or whose movements give zero, makes no row;
    // the row of a balance at an end of the interval has no movements at all.
    const moved = (g, list) => list.some((c) => { const v = g.get(c.toLowerCase()); return !qIsNull(v) && v.v !== 0; });
    if (read.length && dims.some((c) => /^(регистратор|recorder)$/i.test(c))) {
      const bases = new Set(read.map(base)), turns = resources.filter((c) => Q_VT_TURNOVER.test(c));
      const own = turns.filter((c) => bases.has(base(c)));
      if (own.length) for (const [k, g] of groups) if (touched.has(g) && !moved(g, own)) groups.delete(k);
    }
    const rows = [...groups.values()].filter((g) => !checked.length || checked.some((c) => { const v = g.get(c.toLowerCase()); return !qIsNull(v) && v.v !== 0; }));
    return qTable([...dims, ...resources], rows);
  }

  // Rows of periods given by more dimensions than the query reads: a dimension's value that did not move in a period
  // has no row there, so the balances of the periods are not the sums of the rows; they run from the first ones.
  runningBalances(table, dims, resources, groups) {
    const low = (c) => c.toLowerCase(), marks = table.columns.filter((c) => Q_VT_PERIOD.test(c)).map(low);
    const openings = resources.map(low).filter((c) => /(начальныйостаток|openingbalance)(дт|кт|dr|cr)?$/.test(c));
    if (!marks.length || !openings.length || !groups.size) return;
    const shut = marks.some((m) => !dims.some((c) => low(c) === m));
    const lines = table.columns.filter((c) => !Q_VT_PERIOD.test(c) && !resources.includes(c)).map(low);
    const kept = dims.map(low).filter((c) => !marks.includes(c));
    const key = (r, names) => names.map((c) => qValueKey(r.get(c) || Q_NULL)).join('\u0001');
    const order = (a, b) => { for (const m of marks) { const x = a.get(m) || Q_NULL, y = b.get(m) || Q_NULL, c = /^(регистратор|recorder)$/.test(m) ? qRecorderOrder(x, y) : qCompareForOrder(x, y); if (c) return c; } return 0; };
    const first = new Map();
    for (const r of table.rows) { const k = key(r, lines); const was = first.get(k); if (!was || order(r, was) < 0) first.set(k, r); }
    const over = new Map();
    for (const r of first.values()) { const k = key(r, kept); if (!over.has(k)) over.set(k, []); over.get(k).push(r); }
    if (over.size === first.size && !shut) return;
    const val = (r, c) => { const v = r.get(c); return !v || qIsNull(v) || v.k !== 'num' ? 0 : v.v; };
    const byLine = new Map();
    for (const g of groups.values()) { const k = key(g, kept); if (!byLine.has(k)) byLine.set(k, []); byLine.get(k).push(g); }
    const stems = [...new Set(openings.map((c) => c.replace(/(начальныйостаток|openingbalance)(дт|кт|dr|cr)?$/, '')))];
    const ru = openings.some((c) => /начальныйостаток/.test(c));
    const [open, close, turn, dr, cr] = ru ? ['начальныйостаток', 'конечныйостаток', 'оборот', 'дт', 'кт'] : ['openingbalance', 'closingbalance', 'turnover', 'dr', 'cr'];
    // The expanded balances (СуммаНачальныйРазвернутыйОстатокДт) are the sums of what each line stands at.
    const wide = resources.map(low).filter((c) => /(начальный|opening)(развернутый|extended|split)(остаток|balance)(дт|кт|dr|cr)$/.test(c)).map((c) => [c, c.replace('начальный', 'конечный').replace('opening', 'closing')]);
    if (wide.length) {
      const at = (r) => key(r, dims.map(low));
      const rowsOf = new Map();
      for (const r of table.rows) { const g = at(r); if (!rowsOf.has(g)) rowsOf.set(g, []); rowsOf.get(g).push(r); }
      for (const [k, list] of byLine) {
        if (over.get(k).length < 2 && !shut) continue;
        const stand = new Map(over.get(k).map((r) => [key(r, lines), wide.map(([from]) => val(r, from))]));
        const total = wide.map((_, i) => [...stand.values()].reduce((n, x) => qAdd(n, x[i]), 0));
        for (const g of [...list].sort(order)) {
          wide.forEach(([from], i) => g.set(from, qNum(total[i])));
          for (const r of (rowsOf.get(at(g)) || []).sort(order)) {
            const own = stand.get(key(r, lines));
            wide.forEach(([, to], i) => { const now = val(r, to); total[i] = qAdd(qAdd(total[i], now), -own[i]); own[i] = now; });
          }
          wide.forEach(([, to], i) => g.set(to, qNum(total[i])));
        }
      }
    }
    for (const [k, list] of byLine) {
      if (over.get(k).length < 2 && !shut) continue;
      list.sort(order);
      for (const [stem, sided] of stems.flatMap((x) => [[x, false], [x, true]])) {
        if (!openings.includes(stem + open + (sided ? dr : ''))) continue;
        const net = (r, form) => (sided ? qAdd(val(r, stem + form + dr), -val(r, stem + form + cr)) : val(r, stem + form));
        const rows = over.get(k);
        const some = (side, test) => sided && rows.some((r) => test(val(r, stem + open + side))) || list.some((r) => sided && test(val(r, stem + close + side)));
        const active = some(dr, (v) => v < 0) && !some(cr, (v) => v !== 0), passive = some(cr, (v) => v < 0) && !some(dr, (v) => v !== 0);
        const put = (g, form, v) => {
          if (!sided) { g.set(stem + form, qNum(v)); return; }
          g.set(stem + form + dr, qNum(passive ? 0 : active ? v : Math.max(v, 0)));
          g.set(stem + form + cr, qNum(active ? 0 : passive ? -v : Math.max(-v, 0)));
        };
        let sum = rows.reduce((n, r) => qAdd(n, net(r, open)), 0);
        for (const g of list) { put(g, open, sum); sum = qAdd(sum, net(g, turn)); put(g, close, sum); }
      }
    }
  }

  // A virtual table with parameters. Rows given for it are kept but for those its condition refuses;
  // none given, the records of the register given: computed of them. null — not one of these.
  virtualOf(src, alias, reads) {
    const parts = String(src.name).split('.');
    if (parts.length !== 3 || !/^(регистрсведений|регистрнакопления|informationregister|accumulationregister)$/i.test(parts[0])) return null;
    const kind = VT_KINDS[parts[2].toLowerCase()];
    if (!kind) return null;
    const given = this.env.table(tableKey(src.name));
    const params = src.params || [];
    const at = (n) => (params[n] && !(params[n].type === 'Literal' && params[n].valueType === 'null') ? params[n] : null);
    const condition = at(kind.condition);
    const holds = (table) => (r) => {
      if (!condition) return true;
      const source = { alias: '', name: parts.slice(0, 2).join('.'), columns: table.columns, rows: table.rows, table };
      try { return (given ? this.known(() => this.truth(this.eval(condition, { env: new Map([['', r]]), sources: [source] }))) : this.truth(this.eval(condition, { env: new Map([['', r]]), sources: [source] }))) === true; }
      // Rows given without a field of the condition: taken as chosen by it.
      catch (e) { if (e instanceof QueryGap && e.kind === 'field' && given) return true; throw e; }
    };
    if (given) return condition ? { ...given, rows: given.rows.filter(holds(given)) } : given;
    const base = this.env.table(tableKey(parts.slice(0, 2).join('.'))) || (this.env.assumed && !this.env.generator && this.env.assumed(parts.slice(0, 2).join('.')));
    const fields = base && this.env.meta ? this.env.meta(parts.slice(0, 2).join('.')) : null;
    if (!fields || !fields.some((f) => f.dimension || f.resource)) return null;
    const names = (test) => fields.filter(test).map((f) => f.name).filter((n) => !base.rows.length || base.columns.some((c) => c.toLowerCase() === n.toLowerCase()));
    let dims = names((f) => f.dimension);
    let resources = names((f) => f.resource);
    const date = (n) => {
      const e = at(n);
      if (!e) return null;
      const v = this.eval(e, { env: new Map(), sources: [] });
      const edge = qEdge(v);
      if (edge === undefined) throw new QueryUnsupported('Граница периода ' + src.name);
      return edge;
    };
    const recorderOf = (r) => r.get('регистратор') || r.get('recorder') || Q_NULL;
    // A record against a bound: a МоментВремени tells apart the documents of its second.
    const against = (p, r, edge) => qCompareValues(p, edge) || (edge.moment ? this.recorderOrder(recorderOf(r), edge.moment) : 0);
    const off = (r) => { const v = r.get('активность') || r.get('active'); return !!v && v.k === 'bool' && !v.v; };
    const period = (r) => r.get('период') || r.get('period') || Q_NULL;
    const rows = base.rows.filter((r) => !off(r)).filter(holds(base));
    const keyOf = (r) => dims.map((d) => qValueKey(r.get(d.toLowerCase()) || Q_NULL)).join('\u0001');
    if (kind.slice) {
      const edge = date(0);
      const best = new Map();
      for (const r of rows) {
        const p = period(r);
        if (p.k !== 'date') throw new QueryGap('field', parts.slice(0, 2).join('.') + '.Период');
        const side = edge ? against(p, r, edge) * kind.slice : -1;
        if (side > 0 || (side === 0 && edge.shut)) continue;
        const k = keyOf(r), was = best.get(k);
        if (!was || qCompareValues(p, period(was)) * kind.slice > 0) best.set(k, r);
      }
      return { ...base, rows: [...best.values()] };
    }
    const sign = (r) => {
      const v = r.get('виддвижения') || r.get('recordtype');
      if (!v || qIsNull(v)) return null;
      return /(расход|expense)$/i.test(v.text || v.v || '') ? -1 : 1;
    };
    // A register of turnovers has no ВидДвижения.
    const balance = kind.balance || rows.some((r) => sign(r) !== null);
    if (kind.balance && rows.some((r) => sign(r) === null)) throw new QueryGap('field', parts.slice(0, 2).join('.') + '.ВидДвижения');
    const word = at(2) && !kind.onlyBalance ? String(at(2).name || (at(2).parts || []).join('.') || '').toUpperCase() : '';
    // Поля периодичности: of АВТО — those the query reads.
    const readOf = reads && (reads.byAlias.get(String(alias || parts[1] + parts[2]).toLowerCase()) || new Map());
    const isRead = (c) => !reads || reads.unknown || readOf === '*' || reads.loose.has('*') || readOf.has(c.toLowerCase()) || (reads.loose.has(c.toLowerCase()) && !reads.outputs.has(c.toLowerCase())) || (reads.single && reads.loose.has(c.toLowerCase()));
    const auto = /^(АВТО|AUTO)$/.test(word), byRecord = /^(ЗАПИСЬ|RECORD)$/.test(word), byRecorder = byRecord || /^(РЕГИСТРАТОР|RECORDER)$/.test(word);
    const whole = !word || /^(ПЕРИОД|PERIOD)$/.test(word);
    if (!whole && !auto && !byRecorder && !qPERIODS[word]) throw new QueryUnsupported('Периодичность ' + word + ' таблицы ' + src.name);
    const marks = whole ? [] : auto ? [...Q_VT_AUTO.keys()].filter(isRead) : byRecord ? ['Период', 'Регистратор', 'НомерСтроки'] : byRecorder ? ['Период', 'Регистратор'] : ['Период'];
    const fine = marks.some((m) => m === 'Регистратор' || m === 'НомерСтроки');
    // Balances of periods run on: they are of the dimensions the query reads.
    // A record that moves none of the resources read makes no row.
    let moves = null;
    if (marks.length && kind.both) {
      dims = dims.filter(isRead);
      const used = resources.filter((x) => ['НачальныйОстаток', 'Приход', 'Расход', 'Оборот', 'КонечныйОстаток'].some((f) => isRead(x + f)));
      if (used.length) resources = used;
      const low = resources.map((x) => x.toLowerCase());
      moves = (r) => low.some((x) => { const v = r.get(x); return v && v.k === 'num' && v.v !== 0; });
    }
    const bounds = kind.both && marks.length && at(3) ? String(at(3).name || (at(3).parts || []).join('.') || '').toUpperCase() : '';
    const from = kind.onlyBalance ? null : date(0), to = kind.onlyBalance ? date(0) : date(1);
    // ОстаткиИОбороты keeps the document of a МоментВремени shut out by its Граница: what of the others is not known.
    if (kind.both && [from, to].some((x) => x && x.moment && x.shut)) throw new QueryUnsupported('Граница с МоментВремени, ВидГраницы.Исключая в ' + src.name);
    const groups = new Map();
    const colNames = new Map();
    // КоличествоПриход in lower case: made once.
    const col = (x, f) => { let m = colNames.get(x); if (!m) colNames.set(x, m = new Map()); let c = m.get(f); if (!c) m.set(f, c = (x + f).toLowerCase()); return c; };
    const forms = kind.onlyBalance ? ['Остаток'] : kind.both ? ['НачальныйОстаток', 'Приход', 'Расход', 'Оборот', 'КонечныйОстаток'] : balance ? ['Приход', 'Расход', 'Оборот'] : ['Оборот'];
    // The period the interval begins in is shown by the interval's own start.
    const markOf = (m, r, p) => {
      if (m === 'Регистратор' || m === 'НомерСтроки') { const v = r.get(m.toLowerCase()) || r.get(m === 'Регистратор' ? 'recorder' : 'linenumber'); if (!v) throw new QueryGap('field', parts.slice(0, 2).join('.') + '.' + m); return v; }
      const by = auto ? Q_VT_AUTO.get(m) : byRecorder ? 'СЕКУНДА' : word;
      const start = qPeriodEdge(qDateOf(p), by, true);
      return from && qCompareValues(start, from) < 0 ? from : start;
    };
    const running = new Map();
    for (const r of rows) {
      const p = period(r);
      if ((from || to || word) && p.k !== 'date') throw new QueryGap('field', parts.slice(0, 2).join('.') + '.Период');
      // Остатки: before the date; the end of the turnovers is in them.
      if (to) { const side = against(p, r, to); if (side > 0 || (side === 0 && (kind.onlyBalance ? !to.open : to.shut))) continue; }
      const since = from ? against(p, r, from) : 1, before = since < 0 || (since === 0 && !!from.shut);
      if (before && !kind.both) continue;
      if (moves && !moves(r)) continue;
      const own = before ? [] : marks.map((m) => markOf(m, r, p));
      // A document may move the register on several dates: with balances each has its row.
      const k = own.map(qValueKey).join('\u0002') + (fine && kind.both && !before ? '\u0002' + p.v : '') + '\u0001' + keyOf(r);
      let g = groups.get(k);
      if (!g) {
        g = new Map([...own.map((v, i) => [marks[i].toLowerCase(), v]), ...dims.map((d) => [d.toLowerCase(), r.get(d.toLowerCase()) || Q_NULL]), ...resources.flatMap((x) => forms.map((f) => [col(x, f), Q_ZERO]))]);
        groups.set(k, g);
        if (marks.length && kind.both) {
          const line = keyOf(r);
          if (!running.has(line)) running.set(line, { opening: null, list: [] });
          if (before) running.get(line).opening = g; else running.get(line).list.push({ g, at: p, recorder: r.get('регистратор') || r.get('recorder'), line: r.get('номерстроки') || r.get('linenumber') });
        }
      }
      const s = sign(r) ?? 1;
      for (const x of resources) {
        const v = r.get(x.toLowerCase());
        if (qIsNull(v) || v.k !== 'num') continue;
        if (v.v === 0) continue;
        const add = (f, n) => { const c = col(x, f), was = g.get(c); if (was) g.set(c, was.v === 0 ? qNum(n) : qNum(qAdd(was.v, n))); };
        const signed = balance ? s * v.v : v.v;
        if (before) add('НачальныйОстаток', signed);
        else { add('Оборот', signed); if (balance) add(s > 0 ? 'Приход' : 'Расход', v.v); }
        add('КонечныйОстаток', signed);
        add('Остаток', signed);
      }
    }
    if (marks.length && kind.both) {
      const out = [];
      for (const { opening, list } of running.values()) {
        // Of two documents of one second and of different kinds the first is told by the base alone: it matters to the balances read.
        const strict = fine && resources.some((x) => isRead(x + 'НачальныйОстаток') || isRead(x + 'КонечныйОстаток'));
        list.sort((a, b) => qCompareValues(a.at, b.at) || (strict ? this.recorderOrder(a.recorder, b.recorder) : qRecorderOrder(a.recorder, b.recorder)) || (fine && a.line && b.line ? qCompareForOrder(a.line, b.line) : 0));
        const sum = new Map(resources.map((x) => [x, opening ? opening.get((x + 'КонечныйОстаток').toLowerCase()).v : 0]));
        const rowAt = (point) => {
          const g = new Map([...marks.map((m) => [m.toLowerCase(), m === 'Регистратор' ? { k: 'undef' } : m === 'НомерСтроки' ? qNum(0) : markOf(m, null, point)]), ...dims.map((d) => [d.toLowerCase(), (opening || list[0].g).get(d.toLowerCase()) || Q_NULL]), ...resources.flatMap((x) => forms.map((f) => [col(x, f), Q_ZERO]))]);
          for (const x of resources) for (const f of ['НачальныйОстаток', 'КонечныйОстаток']) g.set(col(x, f), qNum(sum.get(x)));
          return g;
        };
        const same = (a, b) => marks.every((m) => qValueKey(a.get(m.toLowerCase())) === qValueKey(b.get(m.toLowerCase())));
        // The balance the interval begins with has a row of its own when nothing moved in the first period.
        if (opening && !/^(ДВИЖЕНИЯ|MOVEMENTS)$/.test(bounds) && [...sum.values()].some((v) => v !== 0)) { const g = rowAt(from); if (!list.length || !same(g, list[0].g)) out.push(g); }
        for (const { g } of list) {
          for (const x of resources) {
            g.set(col(x, 'НачальныйОстаток'), qNum(sum.get(x)));
            sum.set(x, qAdd(sum.get(x), g.get(col(x, 'Оборот')).v));
            g.set(col(x, 'КонечныйОстаток'), qNum(sum.get(x)));
          }
          out.push(g);
        }
        // So has the balance it ends with, when nothing moved in the last period.
        if (to && !/^(ДВИЖЕНИЯ|MOVEMENTS)$/.test(bounds) && [...sum.values()].some((v) => v !== 0)) { const g = rowAt(to), last = list.length ? list[list.length - 1].g : null; if (!(last && same(g, last)) && !(!last && from && same(g, rowAt(from)))) out.push(g); }
      }
      return { ...qTable([...marks, ...dims, ...resources.flatMap((x) => forms.map((f) => x + f))], out), periods: true };
    }
    return qTable([...marks, ...dims, ...resources.flatMap((x) => forms.map((f) => x + f))], [...groups.values()]);
  }

  // Documents of one second in the order of the base: by their kinds (the numbers the base gave their tables,
  // not in a dump: the data set's typeOrder), then by the reference.
  recorderOrder(a, b) {
    if (!a || !b || a.k !== 'mdenum' || b.k !== 'mdenum') return 0;
    const kind = (v) => canonRef(v.text).split('.').slice(0, 2).join('.');
    const x = kind(a), y = kind(b);
    if (x === y) return qCompareValues(a, b);
    const order = this.env.typeOrder || [], i = order.indexOf(x), j = order.indexOf(y);
    if (i < 0 || j < 0) {
      if (this.env.generator) return qRecorderOrder(a, b);
      throw new QueryGap('order', [a, b].map((v) => v.text.split('.').slice(0, 2).join('.')).sort().join(', '));
    }
    return Math.sign(i - j);
  }

  tableOf(name) {
    const lname = String(name).toLowerCase();
    if (lname.startsWith('&')) {
      const v = this.param(name.slice(1));
      return this.paramTable(v, name);
    }
    if (this.env.temp.has(lname)) return this.env.temp.get(lname);
    const given = this.env.table(tableKey(name)) || this.constantTable(name);
    // A name of one word is a temporary table; none made and no manager given from outside: no such table.
    if (!given && this.env.ownTemp && !/^(Константы|Constants)$|[.%&]/iu.test(lname)) {
      const text = qPlaced(this.env.source, 'ИЗ|FROM|СОЕДИНЕНИЕ|JOIN', name, 'Таблица не найдена "' + name + '"');
      if (text) throw new QueryFailure(text);
    }
    const t = given || (this.env.generator ? this.env.generator.table(name) : null);
    const empty = t ? null : this.env.assumed && this.env.assumed(name);
    if (empty) return empty;
    if (!t) throw new QueryGap('table', name);
    return t;
  }

  // Константа.X over the table «Константы» of the data: one row with Значение.
  constantTable(name) {
    const m = /^(?:Константа|Constant)\.([^.]+)$/i.exec(name), all = m && this.env.table(tableKey('Константы')), v = all && all.rows[0] && all.rows[0].get(m[1].toLowerCase());
    return v ? qTable(['Значение'], [new Map([['значение', v]])]) : null;
  }

  // A value table (or an array of structures) given as a parameter: ВЫБРАТЬ … ИЗ &Таблица.
  paramTable(v, name) {
    // Неопределено or a plain value in place of a table.
    if (v && !v.mock && ['undef', 'str', 'num', 'bool', 'date'].includes(v.k)) throw new QueryFailure('Неверные параметры "' + name.slice(1) + '"');
    if (!v || v.k !== 'array') throw new QueryUnsupported('Параметр ' + name + ' не таблица значений');
    const columns = v.columnNames ? [...v.columnNames.values()] : [];
    const rows = v.items.map((item) => {
      const row = new Map();
      if (item && item.k === 'struct') for (const [k, f] of item.map) { row.set(k, f.value); if (!v.columnNames && !columns.some((c) => c.toLowerCase() === k)) columns.push(f.name || k); }
      // A cell no code filled holds the empty value of its column.
      if (v.columnNames && this.env.cell && item && item.k === 'struct') for (const c of columns) if (!row.has(c.toLowerCase())) { const x = this.env.cell(item, c.toLowerCase()); if (x && x.k !== 'unknown') row.set(c.toLowerCase(), x); }
      return row;
    });
    // A tabular section or a set of records: its rows know their number, though no code put it there.
    if ((v.part || v.set) && !columns.some((c) => /^(номерстроки|linenumber)$/i.test(c))) { columns.push('НомерСтроки'); rows.forEach((row, i) => row.set('номерстроки', qNum(i + 1))); }
    return qTable(columns, rows);
  }

  param(name) {
    const v = this.env.param(name);
    if (v === undefined) throw new QueryGap('param', name);
    return v;
  }

  // The rows of ИЗ with the joins: each a Map alias -> row (null: the row a left join did not find).
  fromRows(from, reads, where = null) {
    if (!from || !from.length) return { sources: [], rows: [new Map()] };
    // ИЗ А, Б, В ГДЕ В.Ключ = А.Ссылка: joined by the equalities of ГДЕ, each source after one it is tied to.
    if (from.length > 1 && where) {
      const parts = from.map((clause) => this.fromRows([clause], reads)), left = parts.slice(1);
      const done = [...parts[0].sources];
      let rows = parts[0].rows;
      while (left.length) {
        let near = null, at = left.findIndex((p) => (near = this.joinIndex(where, p, [...done, ...p.sources])));
        if (at < 0) at = 0;
        const [next] = left.splice(at, 1);
        done.push(...next.sources);
        const out = [];
        for (const r of rows) for (const i of near ? near(r) : next.rows.keys()) { const env = new Map(r); for (const [k, v] of next.rows[i]) env.set(k, v); out.push(env); qTooMany(out); }
        rows = out;
      }
      return { sources: parts.flatMap((p) => p.sources), rows };
    }
    const sources = [];
    let rows = [new Map()];
    // A source of ИЗ or of a join: its rows as Maps; a nested join (А ЛЕВОЕ СОЕДИНЕНИЕ (Б … В)) gives several aliases.
    const part = (clause) => {
      if (clause.source.type === 'JoinedTable') return this.fromRows(clause.source.clauses, reads);
      const s = this.source(clause, reads);
      return { sources: [s], rows: s.rows.map((x) => new Map([[s.alias, x]])) };
    };
    const merged = (a, b) => { const out = new Map(a); for (const [k, v] of b) out.set(k, v); return out; };
    const none = (list) => new Map(list.map((s) => [s.alias, null]));
    for (const clause of from) {
      const first = part(clause);
      const before = rows;
      rows = [];
      for (const r of before) for (const x of first.rows) { rows.push(merged(r, x)); qTooMany(rows); }
      sources.push(...first.sources);
      for (const j of clause.joins || []) {
        const s = part({ source: j.source, alias: j.alias });
        const left = [...sources];
        sources.push(...s.sources);
        const out = [];
        const matchedRight = new Set();
        const near = this.joinIndex(j.on, s, sources);
        for (const r of rows) {
          let any = false;
          for (const i of near ? near(r) : s.rows.keys()) {
            const env = merged(r, s.rows[i]);
            if (this.truth(this.eval(j.on, { env, sources })) === true) { out.push(env); any = true; matchedRight.add(i); qTooMany(out); }
          }
          if (!any && (j.joinType === 'Left' || j.joinType === 'Full')) out.push(merged(r, none(s.sources)));
        }
        if (j.joinType === 'Right' || j.joinType === 'Full') s.rows.forEach((x, i) => { if (!matchedRight.has(i)) out.push(merged(none(left), x)); });
        rows = out;
      }
    }
    return { sources, rows };
  }

  // The rows of the joined source an equality of ПО lets through: the condition is evaluated for them only.
  // null — no equality of its field with one of the sources before it; every pair is then looked at.
  joinIndex(on, s, sources) {
    if (s.rows.length < 8 || s.sources.some((x) => x.table.generated)) return null;
    const own = new Set(s.sources.map((x) => x.alias));
    const side = (e) => {
      const heads = new Set();
      const walk = (x) => {
        if (!x || typeof x !== 'object') return;
        if (Array.isArray(x)) { x.forEach(walk); return; }
        if (x.type === 'FunctionCall' && /^(ЗНАЧЕНИЕ|VALUE|ТИП|TYPE)$/i.test(x.name)) return;
        if (x.type === 'Select' || x.type === 'Aggregate' || x.type === 'RawExpression' || x.type === 'Identifier') heads.add('?');
        else if (x.type === 'CompoundIdentifier') heads.add(sources.some((o) => o.alias === String(x.parts[0]).toLowerCase()) ? String(x.parts[0]).toLowerCase() : '?');
        else Object.values(x).forEach(walk);
      };
      walk(e);
      return heads.has('?') ? null : [...heads].some((h) => own.has(h)) ? 'own' : 'other';
    };
    const pairs = [];
    const split = (e) => {
      if (!e || e.type !== 'BinaryOp') return;
      if (e.operator === 'AND') { split(e.left); split(e.right); return; }
      if (e.operator !== '=') return;
      const l = side(e.left), r = side(e.right);
      if (l === 'own' && r === 'other') pairs.push([e.left, e.right]);
      else if (l === 'other' && r === 'own') pairs.push([e.right, e.left]);
    };
    split(on);
    if (!pairs.length) return null;
    const keyOf = (n, env) => {
      let k = '';
      for (const p of pairs) { const v = this.eval(p[n], { env, sources }); if (qIsNull(v)) return null; k += qValueKey(v) + '\u0001'; }
      return k;
    };
    const index = new Map();
    try {
      s.rows.forEach((x, i) => { const k = keyOf(0, x); if (k === null) return; if (index.has(k)) index.get(k).push(i); else index.set(k, [i]); });
    } catch { return null; }
    // An expression that cannot be computed for a row is left to the condition itself.
    return (env) => { let k; try { k = keyOf(1, env); } catch { return s.rows.map((_, i) => i); } return k === null ? [] : index.get(k) || []; };
  }

  select(q) {
    let result = this.selectOne(q);
    for (const u of q.unions || []) {
      const next = this.selectOne(u.statement, true);
      if (next.columns.length !== result.columns.length) throw new QueryUnsupported('Разное число полей в ОБЪЕДИНИТЬ');
      const rows = next.rows.map((r) => new Map(result.columns.map((c, i) => [c.toLowerCase(), [...r.values()][i]])));
      result = qTable(result.columns, u.unionType === 'UnionAll' ? [...result.rows, ...rows] : qDistinctRows([...result.rows, ...rows]));
    }
    // УПОРЯДОЧИТЬ ПО after ОБЪЕДИНИТЬ: the parser keeps it with the last query.
    const last = (q.unions && q.unions.length) ? q.unions[q.unions.length - 1].statement : null;
    // Т.Приоритет, a field of one of the queries, is the column it gives.
    const column = (e) => {
      const path = e && e.type === 'CompoundIdentifier' && e.parts.length > 1 ? qPathOf(e) : null;
      for (const s of path ? [last, q, ...q.unions.map((u) => u.statement)] : []) {
        const i = (s.fields || []).findIndex((f) => qPathOf(f.expression) === path);
        if (i >= 0 && result.columns[i]) return { type: 'Identifier', name: result.columns[i] };
      }
      // An expression the first query selects is its column (УПОРЯДОЧИТЬ ПО МАКСИМУМ(Т.Дата)).
      if (!path && e && !/^(Identifier|Literal)$/.test(e.type)) {
        const key = qExprText(e), i = (q.fields || []).findIndex((f) => f.expression && qExprText(f.expression) === key);
        if (i >= 0 && result.columns[i]) return { type: 'Identifier', name: result.columns[i] };
      }
      return e;
    };
    if (last && last.orderBy) result = qTable(result.columns, this.orderOutput(result, last.orderBy.map((it) => ({ ...it, expression: column(it.expression) }))));
    const totals = (last && last.totals) || q.totals;
    return totals ? { ...result, totals: this.totals(result, totals, q, (last && last.orderBy) || q.orderBy || [], !!(q.autoOrder || (last && last.autoOrder))) } : result;
  }

  // ИТОГИ: the records of the result as a tree — { type: overall | group | detail, name, level,
  // row, details, children }; flat — the rows in the order Выбрать() and Выгрузить() give them;
  // by(node, name) — the groups of one grouping under a node (or the whole result), which
  // regroups the details when a grouping before it is passed over (checked in 1C).
  // ИЕРАРХИЯ: a grouping's values stand under records of their folders (type hier); ТОЛЬКО ИЕРАРХИЯ:
  // an element is counted in its folder. nested(node, name) — the records ПоГруппировкамСИерархией gives,
  // every(name) — with the values ВСЕ adds (the points of ПЕРИОДАМИ). Checked in 1C 8.3.27.
  totals(table, spec, q = { fields: [] }, orderBy = [], autoOrder = false) {
    const known = (n) => table.columns.find((c) => c.toLowerCase() === String(n).toLowerCase());
    const plain = (e) => {
      if (Array.isArray(e)) return e.map(plain);
      if (!e || typeof e !== 'object') return e;
      if (e.type === 'CompoundIdentifier' && known(e.parts[e.parts.length - 1])) return { type: 'Identifier', name: e.parts[e.parts.length - 1] };
      return Object.fromEntries(Object.entries(e).map(([k, v]) => [k, plain(v)]));
    };
    const nameOf = (e) => (e.type === 'Identifier' ? e.name : null);
    const fields = (spec.fields || []).map((f) => {
      const e = plain(f.expression);
      const name = known(f.alias || (e.type === 'Aggregate' && nameOf(e.expression)) || nameOf(e) || '');
      if (!name) throw new QueryUnsupported('ИТОГИ по выражению без поля');
      return { key: name.toLowerCase(), expression: e };
    });
    const groups = (spec.by || []).map((g) => {
      const name = nameOf(plain(g.expression)), column = name && known(name);
      if (!column) throw new QueryUnsupported('ИТОГИ ПО ' + ('выражению'));
      return { key: column.toLowerCase(), name: g.alias || column, hier: !!g.hierarchy, only: g.hierarchyType === 'OnlyHierarchy', periods: g.period || g.periods ? g.periodDefinition || {} : null };
    });
    const source = { alias: '', name: 'результат', columns: table.columns, rows: table.rows, table };
    const base = spec.overall ? 1 : 0;
    const totalRow = (rows, path) => {
      const envs = rows.map((r) => new Map([['', r]]));
      const row = new Map(table.columns.map((c) => [c.toLowerCase(), path.get(c.toLowerCase()) || Q_NULL]));
      for (const f of fields) row.set(f.key, this.eval(f.expression, { env: envs[0] || new Map([['', null]]), sources: [source], group: envs }));
      return row;
    };
    const places = new Map();
    const placeOf = (key) => {
      if (!places.has(key)) { const place = new Map(); for (const r of table.rows) { const k = qValueKey(r.get(key)); if (!place.has(k)) place.set(k, place.size); } places.set(key, place); }
      return places.get(key);
    };
    // Those the records are sorted by keep the order of their group.
    const ordered = new Set(orderBy.flatMap((o) => table.columns.filter((c, n) => c.toLowerCase() === String(nameOf(o.expression) || '').toLowerCase() || ((q.fields || [])[n] && JSON.stringify(q.fields[n].expression).toLowerCase() === JSON.stringify(o.expression).toLowerCase()))).map((c) => c.toLowerCase()));
    const build = (rows, i, path) => {
      if (i >= groups.length) return rows.map((row) => ({ type: 'detail', name: '', level: base + groups.length, row, details: [row], children: [], next: i }));
      const g = groups[i];
      const parts = new Map();
      for (const r of rows) { const k = qValueKey(r.get(g.key)); if (!parts.has(k)) parts.set(k, []); parts.get(k).push(r); }
      const group = (list, value, depth) => {
        const own = new Map(path).set(g.key, value);
        return { type: 'group', name: g.name, level: base + i + depth, row: totalRow(list, own), details: list, children: deeper(build(list, i + 1, own), depth), path: own, next: i + 1 };
      };
      // The values stand as they first come in the whole result, not in their group (checked in 1C 8.5.4).
      if (!g.hier) return [...parts.entries()].sort(ordered.has(g.key) ? () => 0 : (a, b) => placeOf(g.key).get(a[0]) - placeOf(g.key).get(b[0])).map(([, list]) => group(list, list[0].get(g.key), 0));
      return this.hierarchyOf(g, rows, sortKey(g), group, (list, value, depth, children) => ({ type: 'hier', name: g.name, level: base + i + depth, row: totalRow(list, new Map(path).set(g.key, value)),
        details: list, children, path: new Map(path), next: -1, group: i }));
    };
    const deeper = (nodes, by) => { if (by) for (const x of nodes) { x.level += by; deeper(x.children, by); } return nodes; };
    // УПОРЯДОЧИТЬ ПО over the records of a hierarchy: a field of the result or an attribute of it.
    const sortKey = (g) => {
      const same = (a, b) => JSON.stringify(a).toLowerCase() === JSON.stringify(b).toLowerCase();
      const items = orderBy.map((o) => {
        const e = o.expression;
        for (let c = 0; c < table.columns.length; c++) {
          const col = table.columns[c].toLowerCase(), f = (q.fields || [])[c];
          if (e.type === 'Identifier' && e.name.toLowerCase() === col) return { col, rest: [], desc: o.direction === 'Desc' };
          if (f && same(e, f.expression)) return { col, rest: [], desc: o.direction === 'Desc' };
          const p = f && f.expression.type === 'CompoundIdentifier' ? f.expression.parts : null;
          if (p && e.type === 'CompoundIdentifier' && e.parts.length > p.length && same(e.parts.slice(0, p.length), p)) return { col, rest: e.parts.slice(p.length), desc: o.direction === 'Desc' };
          if (e.type === 'CompoundIdentifier' && e.parts[0].toLowerCase() === col) return { col, rest: e.parts.slice(1), desc: o.direction === 'Desc' };
        }
        return null;
      });
      if (!items.length || items.includes(null)) return null;
      const read = (row, it) => {
        const v = it.rest.reduce((x, f) => this.deref(x, f), row.get(it.col) || Q_NULL);
        return autoOrder && !it.rest.length && v.k === 'mdenum' ? this.autoKey(v).slice(1) : [v];
      };
      return (a, b) => {
        for (const it of items) {
          const x = read(a, it), y = read(b, it);
          for (let n = 0; n < x.length; n++) { const c = qCompareForOrder(x[n], y[n] || Q_NULL); if (c) return it.desc ? -c : c; }
        }
        return 0;
      };
    };
    let roots = build(table.rows, 0, new Map());
    if (spec.overall && table.rows.length) roots = [{ type: 'overall', name: 'ОБЩИЕ', level: 0, row: totalRow(table.rows, new Map()), details: table.rows, children: roots, path: new Map(), next: 0 }];
    const flat = (nodes) => nodes.flatMap((x) => [x, ...flat(x.children)]);
    // ПоГруппировкам: the records of folders and the ones under them in one row; ПоГруппировкамСИерархией: the top ones.
    const spread = (nodes) => nodes.flatMap((x) => (x.type === 'hier' ? [x, ...spread(x.children)] : [x]));
    const inner = (node) => (!node ? roots : node.type === 'hier' ? [] : node.children);
    const nested = (node, name) => {
      if (name == null) return inner(node);
      const i = groups.findIndex((g) => g.name.toLowerCase() === name.toLowerCase() || g.key === name.toLowerCase());
      if (i < 0) return null;
      if (node && node.type === 'hier') return node.group === i ? node.children : null;
      if (node && node.next === i + 1 && groups[i].hier) return [];
      return under(node, name);
    };
    const every = (node, name) => {
      const i = groups.findIndex((g) => g.name.toLowerCase() === name.toLowerCase() || g.key === name.toLowerCase());
      if (i < 0 || groups[i].hier) return null;
      const g = groups[i], here = by(node, name);
      if (!here) return null;
      const have = new Set(here.map((x) => qValueKey(x.row.get(g.key))));
      const more = new Map();
      const add = (v) => { const k = qValueKey(v); if (!have.has(k) && !more.has(k)) more.set(k, v); };
      if (g.periods) for (const v of this.periodPoints(g.periods, table.rows.map((r) => r.get(g.key)))) add(v);
      else for (const r of table.rows) add(r.get(g.key));
      const path = node && node.path ? node.path : new Map();
      const all = [...here, ...[...more.values()].map((v) => {
        const own = new Map(path).set(g.key, v);
        return { type: 'group', name: g.name, level: here.length ? here[0].level : base + i, row: new Map(table.columns.map((c) => [c.toLowerCase(), own.get(c.toLowerCase()) || Q_NULL])), details: [], children: [], path: own, next: i + 1 };
      })];
      if (!more.size) return here;
      if (g.periods) return all.sort((a, b) => qCompareForOrder(a.row.get(g.key), b.row.get(g.key)));
      const place = new Map();
      for (const r of table.rows) { const k = qValueKey(r.get(g.key)); if (!place.has(k)) place.set(k, place.size); }
      return all.sort((a, b) => place.get(qValueKey(a.row.get(g.key))) - place.get(qValueKey(b.row.get(g.key))));
    };
    const plainRows = (node) => spread(inner(node));
    const by = (node, name) => { const x = under(node, name); return x && spread(x); };
    const under = (node, name) => {
      const l = name.toLowerCase();
      if (l === 'общие' || l === 'overall') return node ? [] : roots.filter((x) => x.type === 'overall');
      const i = groups.findIndex((g) => g.name.toLowerCase() === l || g.key === l);
      if (i < 0) return null;
      if (node && node.type === 'hier') return [];
      if (node && node.next === i) return node.children;
      return deeper(build(node ? node.details : table.rows, i, node && node.path ? node.path : new Map()), node ? node.level + 1 - base - i : 0);
    };
    return { roots, flat, by, nested, every, rows: plainRows };
  }

  // The records of a grouping by hierarchy: node(value) of type hier holds the group of the folder
  // itself and the values under it.
  hierarchyOf(g, rows, order, group, folder) {
    const nodes = new Map();
    const root = { children: [] };
    const nodeOf = (v) => {
      if (qIsNull(v) || v.k !== 'mdenum' || qEmptyRef(v)) return root;
      const k = qValueKey(v);
      if (nodes.has(k)) return nodes.get(k);
      const n = { value: v, own: null, children: [] };
      nodes.set(k, n);
      nodeOf(this.parentOf(v)).children.push(n);
      return n;
    };
    const loose = new Map();
    for (const r of rows) {
      let v = r.get(g.key);
      if (g.only && v && v.k === 'mdenum' && !qEmptyRef(v) && !this.isFolder(v)) v = this.parentOf(v);
      const at = nodeOf(v);
      if (at !== root) { (at.own ||= []).push(r); continue; }
      const k = qValueKey(v);
      if (!loose.has(k)) { const n = { value: v, own: [], children: [] }; loose.set(k, n); root.children.push(n); }
      loose.get(k).own.push(r);
    }
    const all = (n) => [...(n.own || []), ...n.children.flatMap(all)];
    const make = (list, depth) => {
      // The folder itself as a value stands under its own record (not so for ТОЛЬКО ИЕРАРХИЯ).
      const out = list.map((n) => (n.children.length || (!g.only && !n.inner && n.value && n.value.k === 'mdenum' && !qEmptyRef(n.value) && this.isFolder(n.value))
        ? folder(all(n), n.value, depth, make([...(n.own ? [{ value: n.value, own: n.own, children: [], inner: true }] : []), ...n.children], depth + 1))
        : group(n.own, n.value, depth)));
      return order ? out.sort((a, b) => order(a.row, b.row)) : out;
    };
    return make(root.children, 0);
  }

  // Parents that go round (made-up data, a mistake of the mock) end at the value the ring began with.
  parentOf(v) {
    const ref = (x) => !!x && x.k === 'mdenum' && !qEmptyRef(x), key = ref(v) ? qValueKey(v) : null;
    if (key === null) return this.deref(v, 'Родитель');
    this.parents ||= new Map();
    if (!this.parents.has(key)) {
      const parent = this.deref(v, 'Родитель'), seen = new Set();
      let up = parent;
      // A parent further up that is not known is not asked for here.
      const over = (x) => { try { return this.deref(x, 'Родитель'); } catch (e) { if (e instanceof QueryGap) return null; throw e; } };
      while (ref(up) && qValueKey(up) !== key && !seen.has(qValueKey(up))) { seen.add(qValueKey(up)); up = this.parents.get(qValueKey(up)) || over(up); }
      this.parents.set(key, ref(up) && qValueKey(up) === key ? Q_NULL : parent);
    }
    return this.parents.get(key);
  }
  isFolder(v) { const f = this.deref(v, 'ЭтоГруппа'); return f && f.k === 'bool' ? f.v : false; }
  // АВТОУПОРЯДОЧИВАНИЕ of references: folders, then the presentation.
  autoKey(v) {
    const read = (f) => { try { return this.known(() => this.deref(v, f)); } catch (e) { if (e instanceof QueryGap) return Q_NULL; throw e; } };
    const folder = read('ЭтоГруппа');
    const name = read('Наименование');
    return [qNum(folder.k === 'bool' && folder.v ? 0 : 1), qIsNull(name) ? qStr(v.text) : name];
  }

  // The points of ПЕРИОДАМИ(Период, Начало, Конец): the starts of the periods from the start (else of the first date) on.
  periodPoints(def, values) {
    if (!def.periodType) return [];
    const word = String(def.periodType).toUpperCase();
    const dates = values.filter((v) => v && v.k === 'date').sort(qCompareValues);
    const edge = (e, own) => { const v = e ? this.eval(e, { env: new Map(), sources: [] }) : null; return v && v.k === 'date' && !/^00010101/.test(v.v) ? v : own; };
    const from = edge(def.from, dates[0]), to = edge(def.to, dates[dates.length - 1]);
    const out = [];
    if (!from || !to) return out;
    const decade = /^(ДЕКАДА|TENDAYS)$/.test(word);
    let at = decade ? qDecadeStart(from) : qPeriodEdge(qDateOf(from), word, true);
    while (qCompareValues(at, to) <= 0) {
      out.push(at);
      if (out.length > 100000) throw new QueryUnsupported('ПЕРИОДАМИ: больше 100 000 периодов');
      at = decade ? qDecadeNext(at) : qAddPeriod(qDateOf(at), word, 1);
    }
    return out;
  }

  // One ВЫБРАТЬ: inUnion — a part of ОБЪЕДИНИТЬ (its УПОРЯДОЧИТЬ ПО is the whole one's).
  selectOne(q, inUnion = false) {
    // ПЕРВЫЕ 0 gives the columns alone: the sources are not joined.
    if (Number(q.top) === 0 && q.top !== null && q.top !== undefined && !qHasStar(q.fields)) {
      const named = (list) => (list || []).flatMap((c) => (c.source.type === 'JoinedTable' ? named(c.source.clauses) : [{ alias: qAliasOf(c), name: c.source.type === 'Table' ? c.source.name : '', columns: [] }]).concat(named(c.joins)));
      return qTable(this.expandFields(q.fields, named(q.from)).map((f) => f.name), []);
    }
    // What the query reads of the base (mock-needs.mjs), by the values its parameters have now.
    if (this.env.needs) { const own = this.known(() => needsOfSelect(this, q)); this.ready = new Map([...(this.ready || []), ...own]); }
    const none = Number(q.top) === 0 && q.top !== null && q.top !== undefined, { sources, rows } = this.fromRows(q.from, qReads(q), none || (q.where && this.env.star && qSectionReads(q.where)) ? null : q.where);
    if (none) return qTable(this.expandFields(q.fields, sources, q).map((f) => f.name), []);
    const bySection = q.where && this.env.star && qSectionReads(q.where) ? this.sectionsOf(q.where, sources) : [];
    const filtered = bySection.length ? rows.filter((env) => this.sectionFilter(q.where, { env, sources }, bySection)) : q.where ? rows.filter((env) => this.truth(this.eval(q.where, { env, sources })) === true) : rows;
    let fields = this.expandFields(q.fields, sources, q);
    if (q.orderBy && fields.some((f) => f.expression.type === 'TableProjection')) ({ q, fields } = qNestedOrder(q, fields));
    const grouped = (q.groupBy && q.groupBy.length) || fields.some((f) => qHasAggregate(f.expression)) || (q.having && qHasAggregate(q.having));
    let out = [];
    if (grouped) {
      const by = q.groupBy || [];
      // ГРУППИРУЮЩИМ НАБОРАМ: the rows grouped by each set in turn; what the set lacks is NULL, inside an aggregate too.
      // The set () gives the row of totals, as a server base does (a file base leaves it out beside other sets).
      for (const set of q.groupingSets || [by.map((_, i) => i)]) {
        const names = q.groupingSets ? by.map((g) => qPathOf(g)) : null;
        const lacks = names && names.filter((_, i) => !set.includes(i)).filter((n) => !set.some((i) => names[i] === n));
        const more = names ? { lacks, holds: set.map((i) => names[i]) } : { holds: by.map((g) => qPathOf(g)) };
        const groups = new Map();
        for (const env of filtered) {
          const key = set.map((i) => qValueKey(this.eval(by[i], { env, sources }))).join('\u0001');
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(env);
        }
        // Aggregates without СГРУППИРОВАТЬ: one row, also over no rows.
        if (!groups.size && !set.length) groups.set('', []);
        for (const group of groups.values()) {
          const ctx = { env: group[0] || qEmptyEnv(sources), sources, group, ...more };
          if (q.having && this.truth(this.eval(q.having, ctx)) !== true) continue;
          out.push({ ctx, values: fields.map((f) => this.eval(f.expression, ctx)) });
        }
      }
    } else out = filtered.map((env, i) => { const ctx = { env, sources, ...(q.into && !inUnion && !(q.unions && q.unions.length) && !q.orderBy && !q.distinct ? { row: i + 1 } : {}) }; return { ctx, values: fields.map((f) => this.eval(f.expression, ctx)) }; });
    const columns = fields.map((f) => f.name);
    let tableRows = out.map((o) => ({ ...o, row: new Map(columns.map((c, i) => [c.toLowerCase(), o.values[i]])) }));
    if (q.distinct) {
      const seen = new Set();
      tableRows = tableRows.filter((r) => { const k = [...r.row.values()].map(qValueKey).join('\u0001'); if (seen.has(k)) return false; seen.add(k); return true; });
    }
    if (q.orderBy && !inUnion && !(q.unions && q.unions.length)) tableRows = this.orderRows(tableRows, q.orderBy, columns, !!q.autoOrder);
    if (q.top !== undefined && q.top !== null) {
      const n = typeof q.top === 'number' ? q.top : Number(q.top);
      if (!Number.isFinite(n)) throw new QueryUnsupported('ПЕРВЫЕ ' + q.top);
      tableRows = tableRows.slice(0, n);
    }
    return qTable(columns, tableRows.map((r) => r.row));
  }

  // * and Т.* expanded to the sources' columns; a field's name: its alias, its last name, else ПолеN.
  // A query 1C does not run because of a table it reads.
  refused(table, message) {
    const text = qPlaced(this.env.source, 'ИЗ|FROM|СОЕДИНЕНИЕ|JOIN', table, message);
    if (text) throw new QueryFailure(text);
    throw new QueryUnsupported(message);
  }

  expandFields(fields, sources, q = null) {
    const out = [];
    let unnamed = 0;
    // Т.Сделка.Сумма without КАК is СделкаСумма.
    const pathName = (parts) => {
      const l = parts.map((x) => x.toLowerCase()), s = sources.find((x) => x.alias === l[0]);
      const full = !s && sources.map((x) => String(x.name).toLowerCase().split('.')).find((n) => n.length > 1 && n.length < l.length && n.every((x, i) => x === l[i]));
      return columnPath(parts.slice(s ? 1 : full ? full.length : 0));
    };
    const name = (n, given = false) => ({ name: n, given });
    const fieldsOf = (s) => (this.env.star && s.table && !s.table.temporary && /\./.test(String(s.name || '')) && this.env.star(s.name, s.columns)) || s.columns;
    // A tabular section under a star is a nested table; a temporary table, РАЗЛИЧНЫЕ and ОБЪЕДИНИТЬ take none (checked in 1C 8.3.27).
    const field = (s, c, list) => {
      if (!list.sections || !list.sections.has(c)) return { type: 'CompoundIdentifier', parts: [s.alias, c] };
      if (q && q.into) this.refused(s.name, 'В запросе, формирующем временную таблицу, не могут выбираться вложенные таблицы');
      if (q && (q.distinct || (q.unions && q.unions.length))) this.refused(s.name, 'В запросе с предложениями РАЗЛИЧНЫЕ или ОБЪЕДИНИТЬ нельзя использовать вложенные таблицы');
      return { type: 'TableProjection', expression: { type: 'CompoundIdentifier', parts: [s.alias, c] }, fields: [{ expression: { type: 'Identifier', name: '*' } }] };
    };
    // A field that is a tabular section of the table: the nested table of all its fields, as under a star.
    const sectionOf = (e) => {
      const parts = e.type === 'Identifier' ? [e.name] : e.type === 'CompoundIdentifier' && e.parts.length === 2 ? e.parts : null;
      if (!parts || !this.env.star) return null;
      const l = parts[parts.length - 1].toLowerCase();
      for (const s of sources) {
        if ((parts.length === 2 && s.alias !== parts[0].toLowerCase()) || (parts.length === 1 && s.alias === l)) continue;
        const list = fieldsOf(s), c = list.sections && [...list.sections].find((x) => x.toLowerCase() === l);
        // The rows of a section may be written in the row of the object itself.
        if (c) return { s, c, list };
        if (s.columns.some((x) => x.toLowerCase() === l)) return null;
      }
      return null;
    };
    fields.forEach((f, i) => {
      const e = typeof f.expression === 'string' ? { type: 'RawExpression', raw: f.expression } : f.expression;
      if (e.type === 'Identifier' && e.name === '*') {
        for (const s of sources) { const list = fieldsOf(s); for (const c of list) out.push({ name: name(c), expression: field(s, c, list) }); }
        return;
      }
      if (e.type === 'CompoundIdentifier' && e.parts[e.parts.length - 1] === '*') {
        const s = sources.find((x) => x.alias === e.parts[0].toLowerCase());
        if (!s) throw new QueryUnsupported('Нет источника ' + e.parts[0]);
        const list = fieldsOf(s);
        for (const c of list) out.push({ name: name(c), expression: field(s, c, list) });
        return;
      }
      const part = sectionOf(e);
      if (part) { out.push({ name: name(f.alias || part.c, !!f.alias), expression: field(part.s, part.c, part.list) }); return; }
      const shown = presentedPath(e);
      const own = f.alias || (shown ? (shown.parts ? pathName(shown.parts) : shown.name) + 'Представление' : e.type === 'CompoundIdentifier' ? pathName(e.parts) : e.type === 'Identifier' ? e.name : e.type === 'MemberAccess' ? e.member : e.type === 'TableProjection' && e.expression.type === 'CompoundIdentifier' ? e.expression.parts.at(-1) : 'Поле' + (++unnamed));
      out.push({ name: name(own, !!f.alias), expression: e });
    });
    qrFieldNames(out.map((x) => x.name)).forEach((n, i) => { out[i].name = n; });
    return out;
  }

  orderRows(rows, items, columns, autoOrder = false) {
    if (items.some((it) => it.hierarchy)) return this.orderByHierarchy(rows, items, columns, autoOrder);
    // АВТОУПОРЯДОЧИВАНИЕ of references: folders first, then the presentation.
    const auto = (v) => (autoOrder && v && v.k === 'mdenum' && !qEmptyRef(v) ? { auto: this.autoKey(v) } : v);
    const compare = (a, b) => { if (!(a && a.auto) || !(b && b.auto)) return this.sortOrder(a && a.auto ? Q_NULL : a, b && b.auto ? Q_NULL : b); return qCompareForOrder(a.auto[0], b.auto[0]) || qCompareForOrder(a.auto[1], b.auto[1]); };
    const keyed = rows.map((r) => ({ r, keys: items.map((it) => auto(this.orderValue(it.expression, r, columns))) }));
    keyed.sort((a, b) => {
      for (let i = 0; i < items.length; i++) {
        const c = compare(a.keys[i], b.keys[i]);
        if (c) return items[i].direction === 'Desc' ? -c : c;
      }
      return 0;
    });
    return keyed.map((x) => x.r);
  }

  // УПОРЯДОЧИТЬ ПО Ссылка ИЕРАРХИЯ: the rows under the row of their nearest folder that is in the result.
  orderByHierarchy(rows, items, columns, autoOrder) {
    if (!items[0].hierarchy || items.slice(1).some((it) => it.hierarchy)) throw new QueryUnsupported('УПОРЯДОЧИТЬ ПО … ИЕРАРХИЯ не первым полем');
    const sorted = this.orderRows(rows, items.map((it) => ({ ...it, hierarchy: undefined })), columns, autoOrder);
    // The reference the hierarchy goes by: the field itself, or the object the field is an attribute of.
    const refOf = (r) => {
      const v = this.orderValue(items[0].expression, r, columns);
      if (v && v.k === 'mdenum') return v;
      const e = items[0].expression;
      if (e.type !== 'CompoundIdentifier' || !r.ctx) throw new QueryUnsupported('УПОРЯДОЧИТЬ ПО … ИЕРАРХИЯ не по ссылке');
      return this.eval({ type: 'CompoundIdentifier', parts: e.parts.length > 2 ? e.parts.slice(0, -1) : [e.parts[0], 'Ссылка'] }, r.ctx);
    };
    const nodes = sorted.map((r) => ({ r, ref: refOf(r), children: [] }));
    const byRef = new Map();
    for (const n of nodes) if (n.ref && n.ref.k === 'mdenum' && !qEmptyRef(n.ref) && !byRef.has(qValueKey(n.ref))) byRef.set(qValueKey(n.ref), n);
    const roots = [];
    for (const n of nodes) {
      let up = n.ref && n.ref.k === 'mdenum' && !qEmptyRef(n.ref) ? this.parentOf(n.ref) : null;
      while (up && up.k === 'mdenum' && !qEmptyRef(up) && !byRef.has(qValueKey(up))) up = this.parentOf(up);
      const over = up && up.k === 'mdenum' ? byRef.get(qValueKey(up)) : null;
      (over && over !== n ? over.children : roots).push(n);
    }
    const flat = (list) => list.flatMap((n) => [n.r, ...flat(n.children)]);
    return flat(roots);
  }

  // A key of УПОРЯДОЧИТЬ ПО: a field of the result by its name or number, else an expression of the row.
  orderValue(e, r, columns) {
    const byName = (n) => { const i = columns.findIndex((c) => c.toLowerCase() === String(n).toLowerCase()); return i >= 0 ? r.values[i] : undefined; };
    if (e.type === 'Identifier') { const v = byName(e.name); if (v !== undefined) return v; }
    if (e.type === 'Literal' && e.valueType === 'number') { const v = r.values[e.value - 1]; if (v !== undefined) return v; }
    if (e.type === 'CompoundIdentifier' && e.parts.length === 1) { const v = byName(e.parts[0]); if (v !== undefined) return v; }
    if (!r.ctx) throw new QueryUnsupported('УПОРЯДОЧИТЬ ПО выражению в ОБЪЕДИНИТЬ');
    return this.eval(e, r.ctx);
  }

  orderOutput(table, items) {
    const rows = table.rows.map((row) => ({ row, values: [...row.values()] }));
    return this.orderRows(rows, items, table.columns).map((r) => r.row);
  }

  // A name of a source's field: Т.Поле[.Реквизит…], or Поле of the one source holding it.
  field(parts, ctx) {
    const low = qLow(parts), head = low[0];
    let src = ctx.sources.find((s) => s.alias === head);
    // Т.Поле of a row that has it: the usual case.
    if (src && parts.length === 2) { const r = ctx.env.get(head), v = r && r.get(low[1]); if (v !== undefined && v !== null) return v; }
    let rest;
    // Without КАК a field may stand under the full name of its table: Константа.Валюта.Значение.
    const full = src || parts.length < 3 ? null : ctx.sources.find((s) => { const n = String(s.name).toLowerCase(); return n.includes('.') && low.length > n.split('.').length && low.slice(0, n.split('.').length).join('.') === n; });
    if (src) rest = parts.slice(1);
    else if (full) { src = full; rest = parts.slice(String(full.name).split('.').length); }
    else if (this.outer && ctx !== this.outer && parts.length > 1 && [...this.outer.sources, ...((this.outer.outer && this.outer.outer.sources) || [])].some((s) => s.alias === head)) {
      const at = this.outer.sources.some((s) => s.alias === head) ? this.outer : this.outer.outer;
      return this.field(parts, at);
    } else {
      const holders = ctx.sources.filter((s) => s.columns.some((c) => c.toLowerCase() === head));
      if (holders.length !== 1 && ctx.sources.length !== 1) throw new QueryUnsupported('Неоднозначное или неизвестное поле ' + parts.join('.'));
      src = holders[0] || ctx.sources[0];
      rest = parts;
    }
    if (!rest.length) throw new QueryUnsupported('Источник ' + parts.join('.') + ' как значение');
    const row = ctx.env.get(src.alias);
    if (row === null || row === undefined) return Q_NULL;
    const key = rest[0].toLowerCase();
    // In ГДЕ a field of a tabular section: that of the row of the section looked at (sectionFilter).
    if (rest.length > 1 && ctx.part && ctx.part.has(src.alias + '.' + key)) {
      const line = ctx.part.get(src.alias + '.' + key);
      if (!line) return Q_NULL;
      let x = line.get(rest[1].toLowerCase());
      if (x === undefined) x = line.get(this.russianField(src.name + '.' + rest[0], rest[1]).toLowerCase());
      if (x === undefined) throw new QueryGap('field', src.name + '.' + rest[0] + '.' + rest[1]);
      for (const f of rest.slice(2)) x = this.deref(x, f);
      return x;
    }
    // A made-up table makes the column the query asks for.
    if (!row.has(key) && src.table && src.table.generated) this.env.generator.addColumn(src.table, rest[0]);
    let v = row.get(key);
    if (v === undefined && Q_MOMENT_FIELD.test(key) && this.env.moment) v = this.momentOf(row, src.name);
    if (v === undefined && /^(представление|presentation)$/.test(key) && row.get('ссылка')) v = qIsNull(row.get('ссылка')) ? Q_NULL : qStr(this.shown(row.get('ссылка')));
    if (v === undefined && this.env.absent) v = this.env.absent(src.name, rest[0]);
    if (v === undefined) throw new QueryGap('field', src.name + '.' + rest[0]);
    for (const f of rest.slice(1)) v = this.deref(v, f);
    return v;
  }

  // МоментВремени of a document or a register's record: its date and the document.
  momentOf(row, name) {
    const pick = (...names) => names.map((n) => row.get(n)).find((x) => x !== undefined);
    const at = pick('дата', 'date', 'период', 'period'), ref = pick('ссылка', 'ref', 'регистратор', 'recorder');
    if (!at || !ref) throw new QueryGap('field', name + '.' + (at ? 'Ссылка' : 'Дата'));
    return qIsNull(at) || qIsNull(ref) ? Q_NULL : this.env.moment(at, ref);
  }

  // Ref.Description: the standard attribute by its English name, unless the object has one of its own so named.
  russianField(table, field) {
    const l = field.toLowerCase(), ru = isEnglish(l) && (russianAttribute(l) || (l === 'presentation' ? 'Представление' : l === 'pointintime' ? 'МоментВремени' : ''));
    return ru && !(this.env.meta && (this.env.meta(table) || []).some((f) => f.name.toLowerCase() === l)) ? ru : field;
  }

  // Ссылка.Реквизит: the row of the reference's table (Ссылка equal to it) or the data set's object.
  deref(v, field) {
    if (qIsNull(v) || v.k === 'undef') return Q_NULL;
    if (v.k !== 'mdenum') throw new QueryUnsupported('Разыменование значения вида ' + v.k);
    const text = v.text;
    if (/\.пустаяссылка$/i.test(text)) return Q_NULL;
    const parts = text.split('.');
    const table = this.env.table(tableKey(parts.slice(0, 2).join('.')));
    field = this.russianField(parts.slice(0, 2).join('.'), field);
    if (table) {
      const own = this.rowOf(table, v);
      if (own && own.has(field.toLowerCase())) return own.get(field.toLowerCase());
      if (own && Q_MOMENT_FIELD.test(field.toLowerCase()) && this.env.moment) return this.momentOf(own, text);
    }
    if (/^(представление|presentation)$/i.test(field) && !this.env.generator) return qStr(this.shown(v));
    const a = this.env.attribute(v, field);
    if (a !== undefined && a !== null) return a;
    // Т.Ссылка.Товары: a tabular section by way of the reference is a nested table too.
    if (this.env.star && !this.env.generator) {
      const list = this.env.star(parts.slice(0, 2).join('.'), []), part = list && list.sections && [...list.sections].find((x) => x.toLowerCase() === field.toLowerCase());
      if (part) return this.projection({ expression: { type: 'MemberAccess', member: part, expression: { type: 'GivenValue', value: v } }, fields: [{ expression: { type: 'Identifier', name: '*' } }] }, { env: new Map(), sources: [] });
    }
    if (this.env.generator) return this.env.generator.attribute(v, field);
    // A field of several types: an object whose kind has no such attribute gives NULL.
    const fields = this.env.meta && this.env.meta(parts.slice(0, 2).join('.')), l = field.toLowerCase();
    if (fields && fields.length && !fields.some((f) => f.name.toLowerCase() === l) && !/^(представление|presentation|версияданных|dataversion|предопределенный|predefined|имяпредопределенныхданных|predefineddataname|порядок|order|типзначения|valuetype)$/.test(l) && !Q_MOMENT_FIELD.test(l)
      && !(/^[а-яё_\d]+$/.test(l) ? false : /^[a-z]+$/.test(l)) && !this.env.meta(parts.slice(0, 2).join('.') + '.' + field)) return Q_NULL;
    // No object by the reference (a broken one): its attributes are NULL.
    if (this.env.gone && this.env.gone(v)) return Q_NULL;
    // An object met on the way (the parents of a hierarchy): told to the one who fills the data from a base.
    const gap = new QueryGap('field', text + '.' + field);
    if (this.env.needs) this.env.needs.object(text);
    // All of them in one run: the query goes on and fails at its end.
    if (this.gaps) { this.gaps.push(gap); return Q_NULL; }
    throw gap;
  }

  // ПРЕДСТАВЛЕНИЕ(): numbers with groups of digits, dates with the time, an enumeration's synonym.
  shown(v) {
    if (v.k === 'num') { const [whole, frac] = String(Math.abs(v.v)).split('.'); return (v.v < 0 ? '-' : '') + whole.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + (frac ? ',' + frac : ''); }
    if (v.k === 'date') { const d = String(v.v).padEnd(14, '0'); return d.slice(6, 8) + '.' + d.slice(4, 6) + '.' + d.slice(0, 4) + ' ' + Number(d.slice(8, 10)) + ':' + d.slice(10, 12) + ':' + d.slice(12, 14); }
    if (v.k === 'mdenum') {
      if (qEmptyRef(v)) return '';
      const table = this.env.table(tableKey(v.text.split('.').slice(0, 2).join('.'))), row = table && this.rowOf(table, v), given = row && (row.get('представление') || row.get('presentation'));
      if (given && given.k === 'str') return given.v;
      const asked = () => new QueryGap('field', v.text.split('.').slice(0, 2).join('.') + '.Представление');
      // The configuration makes the presentation itself (ОбработкаПолученияПредставления).
      if (!this.env.generator && this.env.ownPresentation && this.env.ownPresentation(v)) throw asked();
      if (this.env.shownFirst && !/^перечислен/i.test(v.text)) { const own = this.env.shown(v, row); if (own != null) return own; throw asked(); }
      const name = row && row.get('наименование');
      if (name && name.k === 'str' && !/^(документ|задач|бизнес)/i.test(v.text)) return name.v;
      const own = this.env.shown ? this.env.shown(v, row) : null;
      if (own != null) return own;
      if (this.env.generator || !this.env.shown || /^перечислен/i.test(v.text)) return v.text.split('.').pop();
      throw asked();
    }
    return qTextOf(v);
  }

  // The row of a table by its Ссылка.
  rowOf(table, v) {
    if (table.generated) return table.rows.find((r) => r.has('ссылка') && qSameRef(r.get('ссылка'), v));
    const known = Q_REF_ROWS.get(table.rows);
    let rows = known && known.size === table.rows.length ? known.map : null;
    if (!rows) {
      rows = new Map();
      for (const r of table.rows) { const x = r.get('ссылка'); if (x && x.k === 'mdenum') { const k = canonRef(x.text); if (!rows.has(k)) rows.set(k, r); } }
      Q_REF_ROWS.set(table.rows, { map: rows, size: table.rows.length });
    }
    return rows.get(canonRef(v.text));
  }

  // The rows of a nested query of В (…): run once, or once for each set of the values it reads of the row
  // (ГДЕ П.Контрагент = Т.Ссылка, Т a source of the query outside).
  nested(q, ctx) {
    this.nestedRows ||= new Map();
    let known = this.nestedRows.get(q);
    if (!known) {
      const own = new Set(), used = new Map();
      const names = (list) => { for (const c of list || []) { if (c.source.type === 'JoinedTable') names(c.source.clauses); const p = c.source.type === 'Table' ? String(c.source.name).split('.') : []; own.add(String(c.alias || (p.length > 2 ? p[1] + p[2] : p[p.length - 1] || '')).toLowerCase()); names(c.joins); } };
      const walk = (x) => {
        if (!x || typeof x !== 'object') return;
        if (Array.isArray(x)) { x.forEach(walk); return; }
        if (x.type === 'Select') names(x.from);
        if (x.type === 'FunctionCall' && /^(ЗНАЧЕНИЕ|VALUE|ТИП|TYPE)$/i.test(x.name)) return;
        if (x.type === 'CompoundIdentifier') used.set(x.parts.join('.').toLowerCase(), x.parts);
        for (const [k, v] of Object.entries(x)) if (k !== 'type') walk(v);
      };
      walk(q);
      const outside = new Set([...(ctx.sources || []), ...((ctx.outer && ctx.outer.sources) || [])].map((s) => s.alias));
      known = { reads: [...used.values()].filter((p) => { const h = p[0].toLowerCase(); return p.length > 1 && !own.has(h) && outside.has(h); }), rows: new Map() };
      this.nestedRows.set(q, known);
    }
    const key = known.reads.map((p) => qValueKey(this.field(p, ctx))).join('\u0001');
    if (!known.rows.has(key)) {
      const was = this.outer;
      if (known.reads.length) this.outer = { env: ctx.env, sources: ctx.sources, outer: was };
      try { known.rows.set(key, this.select(q).rows); } finally { this.outer = was; }
    }
    return known.rows.get(key);
  }

  // Т.Товары.(Номенклатура, Количество): the rows of the tabular section of the reference, a result in the field;
  // without a reference (a join that found nothing) one of no rows. Checked in 1C 8.3.27.
  // The tabular sections a condition reads fields of (Т.Товары.Номенклатура): [{ key, alias, name }].
  sectionsOf(where, sources) {
    const out = new Map();
    qEachPath(where, (parts) => {
      const src = parts.length > 2 && sources.find((s) => s.alias === parts[0].toLowerCase()), l = src ? parts[1].toLowerCase() : '';
      if (!src || !src.table || src.table.temporary || !/\./.test(String(src.name || '')) || src.columns.some((c) => c.toLowerCase() === l)) return;
      const list = this.env.star(src.name, src.columns), c = list && list.sections && [...list.sections].find((x) => x.toLowerCase() === l);
      if (c) out.set(src.alias + '.' + l, { key: src.alias + '.' + l, alias: src.alias, name: String(src.name).split('.').slice(0, 2).join('.') + '.' + c });
    });
    return [...out.values()];
  }

  // ГДЕ over fields of a tabular section takes an object once (checked in 1C 8.5.4 and 8.3.27). Each comparison looks for a
  // row of its own, НЕ of it is «no such row», and only the conditions over sections that end a chain of И are met by one
  // row together: «Ч.А = 1 И Ч.А = 2» takes nothing, «Ч.А = 1 И Ч.А = 2 И Т.Код <> ""» the objects that have both rows.
  // The nested table of the section in the result keeps the rows the whole condition is true for.
  sectionFilter(where, ctx, sections) {
    const keys = new Map(sections.map((s) => [s.key, this.sectionRows(s.name, this.field([s.alias, 'Ссылка'], ctx))]));
    if (this.sectionTest(where, ctx, keys, new Map()) !== true) return false;
    for (const [key, rows] of keys) ctx.env.set('\u0000' + key, new Set(rows.filter((r) => this.sectionTest(where, ctx, keys, new Map([[key, r]])) === true)));
    return true;
  }

  // The condition with the rows of some sections given (part): true, false or null.
  sectionTest(e, ctx, keys, part) {
    const reads = qSectionsRead(e, keys);
    if (!reads.size) return this.truth(this.eval(e, ctx));
    if (e.type === 'UnaryOp' && e.operator === 'NOT') { const t = this.sectionTest(e.operand, ctx, keys, part); return t === null ? null : !t; }
    if (e.type === 'BinaryOp' && e.operator === 'OR') {
      const l = this.sectionTest(e.left, ctx, keys, part);
      if (l === true) return true;
      const r = this.sectionTest(e.right, ctx, keys, part);
      return r === true ? true : l === null || r === null ? null : false;
    }
    if (e.type === 'BinaryOp' && e.operator === 'AND') {
      const all = [], flat = (x) => { if (x.type === 'BinaryOp' && x.operator === 'AND') { flat(x.left); flat(x.right); } else all.push(x); };
      flat(e);
      // The end of the chain met by one row: the conditions over the last section and one over another before them.
      let at = all.length, count = 0, last = null;
      while (at > 0) {
        const own = qSectionsRead(all[at - 1], keys), key = [...own].join();
        if (own.other || own.size > 1 || (!own.size && !own.none)) break;
        at -= 1;
        if (!own.size) continue;
        count += 1;
        if (last !== null && key !== last) break;
        last = key;
      }
      let result = true;
      const met = (t) => { if (t !== true) result = t === null && result !== false ? null : false; return result !== false; };
      if (count < 2 || part.size) at = all.length;
      for (const x of all.slice(0, at)) if (!met(this.sectionTest(x, ctx, keys, part))) return false;
      if (at < all.length) met(this.sectionRow(all.slice(at), ctx, keys, part));
      return result;
    }
    return this.sectionRow([e], ctx, keys, part);
  }

  // Whether rows of the sections the conditions read meet them all.
  sectionRow(list, ctx, keys, part) {
    const free = new Set();
    for (const e of list) for (const k of qSectionsRead(e, keys)) if (!part.has(k)) free.add(k);
    const test = (own) => { let all = true; for (const e of list) { const t = this.truth(this.eval(e, { ...ctx, part: own })); if (t === false) return false; if (t === null) all = null; } return all; };
    if (!free.size) return test(part);
    const names = [...free], walk = (i, own) => (i === names.length ? test(own) === true : keys.get(names[i]).some((r) => walk(i + 1, new Map([...own, [names[i], r]]))));
    return walk(0, part);
  }

  // The rows of a tabular section of an object.
  sectionRows(name, owner) {
    if (!owner || owner.k !== 'mdenum' || qEmptyRef(owner)) return [];
    const memo = (this.sectionIndex ||= new Map());
    if (!memo.has(name)) {
      const q = { type: 'Select', fields: [{ expression: { type: 'Identifier', name: '*' } }], from: [{ source: { type: 'Table', name }, alias: 'Т' }] }, map = new Map(), { rows } = this.fromRows(q.from, [], null);
      for (const env of rows) { const r = env.get('т'), x = r && r.get('ссылка'); if (!x || x.k !== 'mdenum') continue; const k = canonRef(x.text); if (!map.has(k)) map.set(k, []); map.get(k).push(r); }
      memo.set(name, map);
    }
    return memo.get(name).get(canonRef(owner.text)) || [];
  }

  projection(e, ctx) {
    const x = e.expression, parts = x.type === 'CompoundIdentifier' ? x.parts : null, member = x.type === 'MemberAccess' ? x.member : parts ? parts[parts.length - 1] : null;
    if (!member) throw new QueryUnsupported('Вложенная таблица выражения ' + x.type);
    const head = parts && parts.slice(0, -1);
    const source = head && (head.length === 0 ? ctx.sources.length === 1 && ctx.sources[0] : head.length === 1 && ctx.sources.find((s) => s.alias === head[0].toLowerCase()));
    const owner = !parts ? this.eval(x.expression, ctx) : source ? this.field([source.alias, 'Ссылка'], ctx) : this.field(head, ctx);
    if (qIsNull(owner) || owner.k === 'undef' || qEmptyRef(owner)) {
      const at = source && /\./.test(String(source.name || '')) ? [{ alias: member.toLowerCase(), name: String(source.name).split('.').slice(0, 2).join('.') + '.' + member, columns: [], table: {} }] : [];
      return { k: 'rows', columns: this.expandFields(e.fields, at).map((f) => f.name), rows: [] };
    }
    if (owner.k !== 'mdenum') throw new QueryUnsupported('Вложенная таблица значения вида ' + owner.k);
    const name = owner.text.split('.').slice(0, 2).join('.') + '.' + member;
    const own = this.selectOne({ type: 'Select', fields: e.fields, from: [{ source: { type: 'Table', name }, alias: member }],
      ...(e.orderBy ? { orderBy: e.orderBy } : {}), where: { type: 'BinaryOp', operator: '=', left: { type: 'CompoundIdentifier', parts: [member, 'Ссылка'] }, right: { type: 'GivenValue', value: owner } } });
    // The rows the condition over the section took.
    const took = source && ctx.env && ctx.env.get('\u0000' + source.alias + '.' + member.toLowerCase());
    if (took && own.rows.length !== took.size) {
      const only = this.selectOne({ type: 'Select', fields: e.fields, from: [{ source: { type: 'GivenRows', name, rows: [...took].filter(Boolean) }, alias: member }], ...(e.orderBy ? { orderBy: e.orderBy } : {}) });
      return { k: 'rows', columns: own.columns, rows: only.rows };
    }
    return { k: 'rows', columns: own.columns, rows: own.rows };
  }

  truth(v) { return qIsNull(v) ? null : v.k === 'bool' ? v.v : null; }

  eval(e, ctx) {
    // A join of big tables looks at the clock of the run too.
    if (this.env.tick && ((this.evals = (this.evals || 0) + 1) & 1023) === 0) this.env.tick();
    if (ctx.lacks && ctx.lacks.length && e.type !== 'Literal' && e.type !== 'Parameter') {
      const path = qPathOf(e);
      // Т.Контрагент.Код goes with Т.Контрагент.
      if (path && !ctx.holds.some((h) => path === h || path.startsWith(h + '.')) && ctx.lacks.some((n) => path === n || path.startsWith(n + '.') || (/\.(ссылка|ref)$/.test(n) && path.startsWith(n.replace(/[^.]+$/, ''))))) return Q_NULL;
    }
    switch (e.type) {
      case 'Literal':
        if (e.valueType === 'string') return qStr(String(e.value));
        if (e.valueType === 'number') return qNum(Number(e.value));
        if (e.valueType === 'boolean') return qBool(!!e.value);
        if (e.valueType === 'null') return /^(НЕОПРЕДЕЛЕНО|UNDEFINED)$/i.test(e.raw || '') ? { k: 'undef' } : Q_NULL;
        throw new QueryUnsupported('Литерал ' + e.raw);
      case 'Parameter': return this.param(e.name);
      case 'Identifier': return this.field([e.name], ctx);
      case 'CompoundIdentifier': return this.field(e.parts, ctx);
      case 'MemberAccess': return this.deref(this.eval(e.expression, ctx), e.member);
      case 'Aggregate': return this.aggregate(e, ctx);
      case 'CaseWhen': {
        // A number is a condition too: any but 0 is met.
        const met = (v) => this.truth(v) === true || (v.k === 'num' && Number(v.v) !== 0);
        for (const c of e.cases) if (met(this.eval(c.when, ctx))) return this.eval(c.then, ctx);
        return e.else ? this.eval(e.else, ctx) : Q_NULL;
      }
      case 'UnaryOp': {
        const v = this.eval(e.operand, ctx);
        qTakes(e.operator === 'NOT' ? 'НЕ' : e.operator, e.operator === 'NOT' ? 'bool' : 'num', v);
        if (e.operator === 'NOT') { const t = this.truth(v); return t === null ? Q_NULL : qBool(!t); }
        if (e.operator === '-') return qIsNull(v) ? Q_NULL : qNum(-qNumberOf(v));
        if (e.operator === '+') return v;
        throw new QueryUnsupported('Операция ' + e.operator);
      }
      case 'BinaryOp': return this.binary(e, ctx);
      case 'Between': {
        const v = this.eval(e.expression, ctx), a = this.eval(e.from, ctx), b = this.eval(e.to, ctx);
        const low = qIsNull(v) || qIsNull(a) ? null : qCompareValues(v, a) >= 0, high = qIsNull(v) || qIsNull(b) ? null : qCompareValues(v, b) <= 0;
        const t = low === false || high === false ? false : low === null || high === null ? null : true;
        return t === null ? Q_NULL : qBool(e.not ? !t : t);
      }
      case 'Like': {
        const v = this.eval(e.expression, ctx), p = this.eval(e.pattern, ctx);
        if (qIsNull(v) || qIsNull(p)) return Q_NULL;
        qTakes('ПОДОБНО', 'str', v, p);
        const t = qLikeRegex(String(p.v), e.escape ? String(this.eval(e.escape, ctx).v) : '').test(String(v.v));
        return qBool(e.not ? !t : t);
      }
      case 'In': return this.inList(e, ctx);
      case 'TableProjection': return this.projection(e, ctx);
      case 'GivenValue': return e.value;
      case 'FunctionCall': return this.call(e, ctx);
      default: throw new QueryUnsupported('Выражение ' + e.type + (e.raw ? ' ' + e.raw : ''));
    }
  }

  binary(e, ctx) {
    const op = e.operator;
    if (op === 'AND' || op === 'OR') {
      const met = (v) => { qTakes(op === 'AND' ? 'И' : 'ИЛИ', 'bool', v); return this.truth(v); }, left = () => met(this.eval(e.left, ctx));
      let a;
      // A side the data do not hold does not matter when the other one decides.
      try { a = left(); } catch (x) {
        if (!(x instanceof QueryGap) || x.kind !== 'field') throw x;
        let b;
        try { b = met(this.eval(e.right, ctx)); } catch { throw x; }
        if (op === 'AND' ? b === false : b === true) return qBool(op === 'OR');
        throw x;
      }
      if (op === 'AND' && a === false) return qBool(false);
      if (op === 'OR' && a === true) return qBool(true);
      const b = met(this.eval(e.right, ctx));
      if (op === 'AND') return a === true && b === true ? qBool(true) : b === false ? qBool(false) : Q_NULL;
      return b === true ? qBool(true) : a === false && b === false ? qBool(false) : Q_NULL;
    }
    if (op === 'IS NULL' || op === 'IS NOT NULL') { const n = qIsNull(this.eval(e.left, ctx)); return qBool(op === 'IS NULL' ? n : !n); }
    if (op === 'REFS') {
      const v = this.eval(e.left, ctx);
      const t = e.right.type === 'CompoundIdentifier' ? e.right.parts.join('.') : '';
      return qIsNull(v) ? Q_NULL : qBool(v.k === 'mdenum' && canonRef(v.text).startsWith(canonRef(t).toLowerCase() + '.'));
    }
    const a = this.eval(e.left, ctx), b = this.eval(e.right, ctx);
    if (qIsNull(a) || qIsNull(b)) return Q_NULL;
    switch (op) {
      case '=': return qBool(qCompareValues(a, b) === 0);
      case '<>': case '!=': return qBool(qCompareValues(a, b) !== 0);
      case '<': return qBool(this.valueOrder(a, b) < 0);
      case '>': return qBool(this.valueOrder(a, b) > 0);
      case '<=': return qBool(this.valueOrder(a, b) <= 0);
      case '>=': return qBool(this.valueOrder(a, b) >= 0);
      case '+':
        qTakes('+', a.k === 'str' || b.k === 'str' ? 'str' : 'num', a, b);
        if (a.k === 'str' || b.k === 'str') return qStr(qTextOf(a) + qTextOf(b));
        return qNum(qAdd(qNumberOf(a), qNumberOf(b)));
      case '-':
        qTakes('-', 'num', a, b);
        return qNum(qAdd(qNumberOf(a), -qNumberOf(b)));
      case '*': qTakes('*', 'num', a, b); return qNum(qNumberOf(a) * qNumberOf(b));
      case '/': { qTakes('/', 'num', a, b); const d = qNumberOf(b); if (d === 0) throw new QueryFailure('Деление на 0 значения типа Numeric'); return qNum(qNumberOf(a) / d); }
      default: throw new QueryUnsupported('Операция ' + op);
    }
  }

  inList(e, ctx) {
    if (e.expression.type === 'Tuple') return this.tupleIn(e, ctx);
    const v = this.eval(e.expression, ctx);
    if (qIsNull(v)) return Q_NULL;
    let list;
    if (Array.isArray(e.values)) {
      list = [];
      for (const x of e.values) {
        const y = this.eval(x, ctx);
        if (y && y.k === 'array') list.push(...y.items.map((i) => (i && i.k === 'struct' ? [...i.map.values()][0]?.value : i)));
        else list.push(y);
      }
    } else {
      const rows = this.nested(e.values, ctx);
      const index = !e.inHierarchy && v.k !== 'num' && v.k !== 'bool' && this.rowKeys(rows);
      if (index && index.whole && (!rows.length || rows[0].size === 1)) return qBool(index.keys.has(qValueKey(v)) !== !!e.not);
      list = rows.map((r) => [...r.values()][0]);
    }
    let found = list.some((x) => !qIsNull(x) && x && qCompareValues(v, x) === 0);
    // В ИЕРАРХИИ: a value under one of the list; the empty reference holds everything.
    if (e.inHierarchy && !found) {
      const over = new Set(list.filter((x) => x && x.k === 'mdenum' && !qEmptyRef(x)).map(qValueKey));
      found = list.some((x) => x && x.k === 'mdenum' && qEmptyRef(x));
      for (let up = v; !found && over.size && up && up.k === 'mdenum' && !qEmptyRef(up);) { up = this.parentOf(up); found = !!up && up.k === 'mdenum' && over.has(qValueKey(up)); }
    }
    // Not found in a list with NULL: neither true nor false.
    if (!found && list.some((x) => qIsNull(x))) return Q_NULL;
    return qBool(e.not ? !found : found);
  }

  // The rows of a nested query as keys; whole — none of them holds NULL or a number (a boolean equals 1 and 0).
  rowKeys(rows) {
    this.keyed ||= new WeakMap();
    let index = this.keyed.get(rows);
    if (!index) {
      index = { keys: new Set(), whole: true };
      for (const r of rows) { const values = [...r.values()]; if (values.some((v) => qIsNull(v) || v.k === 'num' || v.k === 'bool')) { index.whole = false; break; } index.keys.add(values.map(qValueKey).join('\u0001')); }
      this.keyed.set(rows, index);
    }
    return index;
  }

  // (А, Б) В (ВЫБРАТЬ …): NULL where a comparison with it decides.
  tupleIn(e, ctx) {
    if (e.inHierarchy || Array.isArray(e.values)) throw new QueryUnsupported('Кортеж в В');
    const own = e.expression.items.map((x) => this.eval(x, ctx));
    const rows = this.nested(e.values, ctx);
    const index = this.rowKeys(rows);
    if (index.whole && !own.some((v) => qIsNull(v) || v.k === 'num' || v.k === 'bool')) return qBool(index.keys.has(own.map(qValueKey).join('\u0001')) !== !!e.not);
    let result = false;
    for (const r of rows) {
      const other = [...r.values()];
      if (other.length !== own.length) throw new QueryUnsupported('Разное число полей кортежа');
      let same = true;
      own.forEach((v, i) => { if (same === false) return; if (qIsNull(v) || qIsNull(other[i])) same = null; else if (qCompareValues(v, other[i]) !== 0) same = false; });
      if (same) { result = true; break; }
      if (same === null) result = null;
    }
    return result === null ? Q_NULL : qBool(e.not ? !result : result);
  }

  // УПОРЯДОЧИТЬ ПО a reference of several kinds: as the base orders them, an empty one by its kind too.
  sortOrder(a, b) {
    return a && b && a.k === 'mdenum' && b.k === 'mdenum' && !this.env.generator ? this.recorderOrder(a, b) : qCompareForOrder(a, b);
  }

  valueOrder(a, b) { return a.k === 'mdenum' && b.k === 'mdenum' ? this.recorderOrder(a, b) : qCompareValues(a, b); }

  aggregate(e, ctx) {
    if (!ctx.group) throw new QueryUnsupported('Агрегатная функция вне группировки');
    const star = e.expression && e.expression.type === 'Identifier' && e.expression.name === '*';
    let values = star ? ctx.group.map(() => qNum(1)) : ctx.group.map((env) => this.eval(e.expression, { ...ctx, env, group: null })).filter((v) => !qIsNull(v));
    if (e.distinct) { const seen = new Set(); values = values.filter((v) => { const k = qValueKey(v); if (seen.has(k)) return false; seen.add(k); return true; }); }
    switch (e.aggregateType) {
      case 'Count': return qNum(values.length);
      case 'Sum': qTakes('СУММА', 'num', ...values); return values.length ? qNum(qSum(values.map(qNumberOf))) : Q_NULL;
      case 'Avg': qTakes('СРЕДНЕЕ', 'num', ...values); return values.length ? qNum(qSum(values.map(qNumberOf)) / values.length) : Q_NULL;
      case 'Min': return values.length ? values.reduce((m, v) => (this.valueOrder(v, m) < 0 ? v : m)) : Q_NULL;
      case 'Max': return values.length ? values.reduce((m, v) => (this.valueOrder(v, m) > 0 ? v : m)) : Q_NULL;
      default: throw new QueryUnsupported('Агрегат ' + e.aggregateType);
    }
  }

  call(e, ctx) {
    const name = String(e.name).toUpperCase();
    const arg = (i) => this.eval(e.args[i], ctx);
    const word = (i) => { const x = e.args[i]; return x && x.type === 'Identifier' ? x.name.toUpperCase() : String(this.eval(x, ctx).v || '').toUpperCase(); };
    switch (name) {
      // The number of the row put into a temporary table (8.5.1).
      case 'АВТОНОМЕРЗАПИСИ': case 'RECORDAUTONUMBER':
        if (!ctx.row) throw new QueryUnsupported('АВТОНОМЕРЗАПИСИ здесь');
        return qNum(ctx.row);
      case 'СГРУППИРОВАНОПО': case 'GROUPEDBY': {
        if (!ctx.holds) throw new QueryUnsupported('СГРУППИРОВАНОПО вне группировки');
        return qBool(ctx.holds.includes(qPathOf(e.args[0])));
      }
      case 'УНИКАЛЬНЫЙИДЕНТИФИКАТОР': case 'UUID': {
        const v = arg(0);
        if (qIsNull(v)) return Q_NULL;
        const id = v.k === 'mdenum' && (qEmptyRef(v) ? '00000000-0000-0000-0000-000000000000' : this.env.refId ? this.env.refId(v.text) : (/\.([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i.exec(v.text) || [])[1]);
        if (!id || !this.env.uuid) throw new QueryUnsupported('УНИКАЛЬНЫЙИДЕНТИФИКАТОР значения ' + (v.text || v.k));
        return this.env.uuid(id.toLowerCase());
      }
      case 'ЕСТЬNULL': case 'ISNULL': { const v = arg(0); return qIsNull(v) ? arg(1) : v; }
      case 'ЗНАЧЕНИЕ': case 'VALUE': {
        const x = e.args[0];
        const text = x.type === 'CompoundIdentifier' ? x.parts.join('.') : x.type === 'Identifier' ? x.name : null;
        if (!text) throw new QueryUnsupported('ЗНАЧЕНИЕ(' + x.type + ')');
        return { k: 'mdenum', text: refSpelling(text) };
      }
      case 'ДАТАВРЕМЯ': case 'DATETIME': {
        const n = e.args.map((_, i) => qNumberOf(arg(i)));
        const p = (x, w = 2) => String(x || 0).padStart(w, '0');
        return { k: 'date', v: p(n[0], 4) + p(n[1]) + p(n[2]) + p(n[3]) + p(n[4]) + p(n[5]) };
      }
      case 'ПОДСТРОКА': case 'SUBSTRING': { const v = arg(0); if (qIsNull(v)) return Q_NULL; qTakes('ПОДСТРОКА', 'str', v); const s = qTextOf(v); return qStr(s.substr(Math.max(qNumberOf(arg(1)), 1) - 1, qNumberOf(arg(2)))); }
      case 'ДЛИНАСТРОКИ': case 'STRINGLENGTH': { const v = arg(0); return qIsNull(v) ? Q_NULL : qNum(qTextOf(v).length); }
      case 'ВРЕГ': case 'UPPER': { const v = arg(0); return qIsNull(v) ? Q_NULL : qStr(qTextOf(v).toUpperCase()); }
      case 'НРЕГ': case 'LOWER': { const v = arg(0); return qIsNull(v) ? Q_NULL : qStr(qTextOf(v).toLowerCase()); }
      case 'СОКРЛП': case 'TRIMALL': { const v = arg(0); return qIsNull(v) ? Q_NULL : qStr(qTextOf(v).trim()); }
      case 'СОКРЛ': case 'TRIML': { const v = arg(0); return qIsNull(v) ? Q_NULL : qStr(qTextOf(v).replace(/^\s+/, '')); }
      case 'СОКРП': case 'TRIMR': { const v = arg(0); return qIsNull(v) ? Q_NULL : qStr(qTextOf(v).replace(/\s+$/, '')); }
      case 'СТРНАЙТИ': case 'STRFIND': { const v = arg(0); return qIsNull(v) ? Q_NULL : qNum(qTextOf(v).toLowerCase().indexOf(qTextOf(arg(1)).toLowerCase()) + 1); }
      case 'СТРЗАМЕНИТЬ': case 'STRREPLACE': { const v = arg(0); if (qIsNull(v)) return Q_NULL; const what = qTextOf(arg(1)), put = qTextOf(arg(2)); return qStr(what ? qTextOf(v).replace(new RegExp(what.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), () => put) : qTextOf(v)); }
      case 'ЛЕВ': case 'LEFT': { const v = arg(0); return qIsNull(v) ? Q_NULL : qStr(qTextOf(v).slice(0, qNumberOf(arg(1)))); }
      case 'ПРАВ': case 'RIGHT': { const v = arg(0), n = qNumberOf(arg(1)); return qIsNull(v) ? Q_NULL : qStr(n ? qTextOf(v).slice(-n) : ''); }
      case 'ТИП': case 'TYPE': {
        const t = e.args[0], text = t.type === 'CompoundIdentifier' ? t.parts.join('.') : t.type === 'Identifier' ? t.name : '';
        const type = Q_TYPES[text.toLowerCase()] || refTypeOf(text + '.Х');
        if (!type) throw new QueryUnsupported('ТИП(' + text + ')');
        return { k: 'type', name: type };
      }
      case 'ТИПЗНАЧЕНИЯ': case 'VALUETYPE': {
        const v = arg(0);
        const type = { num: 'Число', str: 'Строка', bool: 'Булево', date: 'Дата', null: 'Null', undef: 'Неопределено' }[qIsNull(v) ? 'null' : v.k] || (v.k === 'mdenum' && refTypeOf(v.text));
        if (!type) throw new QueryUnsupported('ТИПЗНАЧЕНИЯ значения вида ' + v.k + (v.text ? ' ' + v.text : ''));
        return { k: 'type', name: type };
      }
      case 'LOG': case 'LOG10': case 'EXP': case 'SIN': case 'COS': case 'TAN': case 'ACOS': case 'ASIN': case 'ATAN': case 'SQRT': {
        const v = arg(0);
        return qIsNull(v) ? Q_NULL : qMath(Math[name.toLowerCase()](qNumberOf(v)), name);
      }
      case 'POW': { const a = arg(0), b = arg(1); return qIsNull(a) || qIsNull(b) ? Q_NULL : qMath(qNumberOf(a) ** qNumberOf(b), name); }
      case 'ПРЕДСТАВЛЕНИЕ': case 'PRESENTATION': case 'ПРЕДСТАВЛЕНИЕССЫЛКИ': case 'REFPRESENTATION': { const v = arg(0); return qIsNull(v) || (v.k === 'mdenum' && qEmptyRef(v)) ? Q_NULL : /^(ПРЕДСТАВЛЕНИЕССЫЛКИ|REFPRESENTATION)$/.test(name) && v.k !== 'mdenum' ? v : qStr(this.shown(v)); }
      case 'ОКР': case 'ROUND': { const v = arg(0); if (qIsNull(v)) return Q_NULL; const d = e.args[1] ? qNumberOf(arg(1)) : 0; return qNum(qRound(qNumberOf(v), d)); }
      case 'ЦЕЛ': case 'INT': { const v = arg(0); return qIsNull(v) ? Q_NULL : qNum(Math.trunc(qNumberOf(v))); }
      case 'АБС': case 'ABS': { const v = arg(0); return qIsNull(v) ? Q_NULL : qNum(Math.abs(qNumberOf(v))); }
      case 'ГОД': case 'YEAR': case 'КВАРТАЛ': case 'QUARTER': case 'МЕСЯЦ': case 'MONTH': case 'ДЕНЬ': case 'DAY': case 'НЕДЕЛЯ': case 'WEEK':
      case 'ДЕНЬГОДА': case 'DAYOFYEAR': case 'ДЕНЬНЕДЕЛИ': case 'WEEKDAY': case 'ЧАС': case 'HOUR': case 'МИНУТА': case 'MINUTE': case 'СЕКУНДА': case 'SECOND': {
        const v = arg(0);
        qTakes(name, 'date', v);
        return qIsNull(v) ? Q_NULL : qNum(qDatePart(qDateOf(v), name));
      }
      case 'НАЧАЛОПЕРИОДА': case 'BEGINOFPERIOD': case 'КОНЕЦПЕРИОДА': case 'ENDOFPERIOD': {
        const v = arg(0);
        return qIsNull(v) ? Q_NULL : qPeriodEdge(qDateOf(v), e.args[1] ? word(1) : 'ДЕНЬ', name === 'НАЧАЛОПЕРИОДА' || name === 'BEGINOFPERIOD');
      }
      case 'ДОБАВИТЬКДАТЕ': case 'DATEADD': {
        const v = arg(0);
        return qIsNull(v) ? Q_NULL : qAddPeriod(qDateOf(v), word(1), qNumberOf(arg(2)));
      }
      case 'РАЗНОСТЬДАТ': case 'DATEDIFF': {
        const a = arg(0), b = arg(1);
        if (qIsNull(a) || qIsNull(b)) return Q_NULL;
        return qNum(qDateDiff(qDateOf(a), qDateOf(b), word(2)));
      }
      case 'ВЫРАЗИТЬ': case 'CAST': {
        const v = arg(0);
        const t = e.args[1];
        const type = t && (t.type === 'FunctionCall' ? t.name : t.type === 'Identifier' ? t.name : t.type === 'CompoundIdentifier' ? t.parts.join('.') : '');
        if (/^(число|number)$/i.test(type)) {
          if (qIsNull(v)) return Q_NULL;
          const n = qNumberOf(v);
          const scale = t.args && t.args[1] ? qNumberOf(this.eval(t.args[1], ctx)) : 0;
          return qNum(qRound(n, scale));
        }
        if (/^(строка|string)$/i.test(type)) {
          if (qIsNull(v)) return Q_NULL;
          const len = t.args && t.args[0] ? qNumberOf(this.eval(t.args[0], ctx)) : 0;
          const s = qTextOf(v);
          return qStr(len ? s.slice(0, len) : s);
        }
        if (/^(дата|date|булево|boolean)$/i.test(type)) return v;
        // A reference type: the value when it is of it, else NULL.
        if (refTypeOf(type + '.Х')) return v && v.k === 'mdenum' && canonRef(v.text).startsWith(canonRef(type) + '.') ? v : Q_NULL;
        throw new QueryUnsupported('ВЫРАЗИТЬ к ' + (type || '?'));
      }
      default: throw new QueryUnsupported('Функция ' + e.name);
    }
  }
}

function qHasAggregate(e) {
  if (!e || typeof e !== 'object') return false;
  if (e.type === 'Aggregate') return true;
  if (e.type === 'Select') return false;
  return Object.values(e).some((v) => (Array.isArray(v) ? v.some(qHasAggregate) : qHasAggregate(v)));
}

// An expression told by its text: Т.Поле, or the whole of it.
const Q_PATHS = new WeakMap();
// An expression without its places in the text, to compare two of them.
function qExprText(e) { return JSON.stringify(e, (k, v) => (/^(line|column|start|end|pos|offset|range|loc|token|raw|text)$/i.test(k) ? undefined : typeof v === 'string' && k !== 'value' ? v.toLowerCase() : v)); }
function qPathOf(e) {
  if (!Q_PATHS.has(e)) {
    const plain = (k, v) => (k === 'raw' || k === 'start' || k === 'end' || k === 'location' ? undefined : typeof v === 'string' ? v.toLowerCase() : v);
    Q_PATHS.set(e, e.type === 'CompoundIdentifier' ? e.parts.join('.').toLowerCase() : e.type === 'Identifier' ? e.name.toLowerCase() : JSON.stringify(e, plain));
  }
  return Q_PATHS.get(e);
}

export function qAliasOf(clause) {
  const parts = clause.source.type === 'Table' ? String(clause.source.name).split('.') : [];
  return String(clause.alias || (parts.length > 2 ? parts[1] + parts[2] : parts[parts.length - 1] || '')).toLowerCase();
}

// A product of tables that would not fit in memory is not computed.
const Q_MAX_ROWS = 3000000;
function qTooMany(rows) { if (rows.length > Q_MAX_ROWS) throw new QueryUnsupported('соединение таблиц даёт больше ' + Q_MAX_ROWS + ' строк'); }
const qHasStar = (fields) => (fields || []).some((f) => typeof f.expression === 'string' || (f.expression.type === 'Identifier' && f.expression.name === '*') || (f.expression.type === 'CompoundIdentifier' && f.expression.parts.includes('*')));

function qEmptyEnv(sources) { const env = new Map(); for (const s of sources) env.set(s.alias, null); return env; }

// The virtual tables of a register the platform groups by the dimensions a query reads; СрезПоследних is not one.
const Q_GROUPED_REGISTER = /^(регистрнакопления|регистрынакопления|accumulationregisters?|регистрбухгалтерии|регистрыбухгалтерии|accountingregisters?)$/i;
const Q_GROUPED_TABLE = /^(остатки|обороты|остаткииобороты|оборотыдткт|balance|turnovers|balanceandturnovers|drcrturnovers)$/i;
// A resource of such a table: a resource of the register with the table's suffix (КоличествоОстаток, СуммаОборотДт).
const Q_VT_RESOURCE = /(остаток|приход|расход|оборот)(дт|кт)?$|(balance|receipt|expense|turnover)(dr|cr)?$/i;
// The form of a resource in its field: КоличествоКонечныйОстаток is Количество in the form КонечныйОстаток.
const Q_VT_FORM = /(начальный|конечный)?(развернутый)?(остаток|приход|расход|оборот)(дт|кт)?$|(opening|closing)?(extended)?(balance|receipt|expense|turnover)(dr|cr)?$/i;
const Q_VT_TURNOVER =/(приход|расход|оборот)(дт|кт)?$|(receipt|expense|turnover)(dr|cr)?$/i;
// The fields a periodicity of the table adds: they stay in it even when the query does not read them.
// The fields of the periodicity АВТО and the periods they show.
const Q_VT_AUTO = new Map([['ПериодСекунда', 'СЕКУНДА'], ['ПериодМинута', 'МИНУТА'], ['ПериодЧас', 'ЧАС'], ['ПериодДень', 'ДЕНЬ'], ['ПериодНеделя', 'НЕДЕЛЯ'], ['ПериодДекада', 'ДЕКАДА'], ['ПериодМесяц', 'МЕСЯЦ'],
  ['ПериодКвартал', 'КВАРТАЛ'], ['ПериодПолугодие', 'ПОЛУГОДИЕ'], ['ПериодГод', 'ГОД'], ['Регистратор', ''], ['НомерСтроки', '']]);
// References in order (МАКСИМУМ of them, documents of one second): by the kind, then by the reference as the base keeps it (the last groups of the identifier first).
const Q_ORDER_KEYS = new Map();
function qRecorderOrder(a, b) {
  if (!a || !b || a.k !== 'mdenum' || b.k !== 'mdenum') return 0;
  const key = (v) => { let k = Q_ORDER_KEYS.get(v.text); if (k === undefined) { if (Q_ORDER_KEYS.size > 200000) Q_ORDER_KEYS.clear(); Q_ORDER_KEYS.set(v.text, k = made(v)); } return k; };
  const made = (v) => { const m = /^(.*)\.([\da-f]{8})-([\da-f]{4})-([\da-f]{4})-([\da-f]{4})-([\da-f]{12})$/i.exec(v.text); return m ? canonRef(m[1] + '.х') + m[5] + m[6] + m[4] + m[3] + m[2] : canonRef(v.text); };
  const x = key(a), y = key(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
const Q_VT_PERIOD = /^(уточнениепериода|период(секунда|минута|час|день|неделя|декада|месяц|квартал|полугодие|год)?|регистратор|номерстроки|(second|day|week|tendays|month|quarter|halfyear|year)?period|recorder|linenumber)$/i;
// A balance of an accounting register on the Дт side: СуммаОстатокДт, СуммаНачальныйРазвернутыйОстатокДт.
const Q_VT_BALANCE_DR = /(остаток|balance)(дт|dr)$/i;
// A sum of the decimal amounts of a register: as many fraction digits as its terms, so that the
// binary noise of 0.1 + 0.2 - 0.3 is zero, as it is in 1С.
function qAdd(a, b) {
  // 4.000000000000001e-7 is binary noise, not an amount: it has no fraction digits of its own.
  const digits = (x) => { const m = /\.(\d+)$/.exec(String(x)); return m ? m[1].length : 0; };
  const d = Math.min(15, Math.max(digits(a), digits(b)));
  return Number((a + b).toFixed(d));
}
function qSum(list) {
  let digits = 0, sum = 0;
  for (const x of list) { if (!Number.isInteger(x)) { const m = /\.(\d+)$/.exec(String(x)); if (m && m[1].length > digits) digits = m[1].length; } sum += x; }
  return Number(sum.toFixed(Math.min(15, digits)));
}
// ОКР and ВЫРАЗИТЬ … КАК ЧИСЛО: halves away from zero, by the decimal digits (1.005 to 2 digits is 1.01).
function qRound(x, digits) {
  const [m, e = '0'] = String(Math.abs(x)).split('e');
  const n = Math.round(Number(m + 'e' + (Number(e) + digits)));
  return Math.sign(x) * Number(n + 'e' + -digits);
}
function qAccountingRegister(name) {
  return /^(регистрбухгалтерии|регистрыбухгалтерии|accountingregisters?)\./i.test(String(name).replace(/\s+/g, ''));
}
function qGroupedVirtual(name) {
  const p = String(name).replace(/\s+/g, '').split('.');
  return p.length === 3 && Q_GROUPED_REGISTER.test(p[0]) && Q_GROUPED_TABLE.test(p[2]);
}

// What a ВЫБРАТЬ reads of its sources: byAlias alias -> Map lname -> name ('*': all of it); loose: names without
// a source; outputs: the aliases of its fields (УПОРЯДОЧИТЬ ПО Было is not a field of a source); single: one source;
// unknown: a part not parsed, what it reads is not known.
// The virtual tables computed of the register's records: the place of the condition among the parameters.
export const VT_KINDS = { 'срезпоследних': { slice: 1, condition: 1 }, slicelast: { slice: 1, condition: 1 }, 'срезпервых': { slice: -1, condition: 1 }, slicefirst: { slice: -1, condition: 1 },
  'остатки': { balance: true, onlyBalance: true, condition: 1 }, balance: { balance: true, onlyBalance: true, condition: 1 },
  'обороты': { condition: 3 }, turnovers: { condition: 3 }, 'остаткииобороты': { balance: true, both: true, condition: 4 }, balanceandturnovers: { balance: true, both: true, condition: 4 } };
// Each path of fields in an expression (Т.Товары.Номенклатура), the names of metadata and nested queries left out.
export function qEachPath(e, found) {
  if (!e || typeof e !== 'object') return;
  if (Array.isArray(e)) { for (const x of e) qEachPath(x, found); return; }
  if (e.type === 'CompoundIdentifier') { found(e.parts); return; }
  if (e.type === 'Select' || e.type === 'Subquery' || (e.type === 'FunctionCall' && /^(ЗНАЧЕНИЕ|VALUE|ТИП|TYPE)$/i.test(e.name))) return;
  for (const [k, v] of Object.entries(e)) if (k !== 'type' && v && typeof v === 'object') qEachPath(v, found);
}
// The sections (alias.section) a condition reads fields of; other: it reads something else too, none: it reads nothing.
const Q_SECTION_READS = new WeakMap();
function qSectionsRead(e, keys) {
  const known = Q_SECTION_READS.get(e), of = [...keys.keys()].join();
  if (known && known.of === of) return known;
  const out = new Set();
  out.of = of;
  let any = false;
  const walk = (x) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (x.type === 'Select' || x.type === 'Subquery' || x.type === 'Identifier') { any = true; if (x.type === 'Identifier' && /^(ИСТИНА|ЛОЖЬ|TRUE|FALSE|NULL|НЕОПРЕДЕЛЕНО|UNDEFINED)$/i.test(x.name)) return; out.other = true; return; }
    if (x.type === 'FunctionCall' && /^(ЗНАЧЕНИЕ|VALUE|ТИП|TYPE)$/i.test(x.name)) return;
    if (x.type === 'CompoundIdentifier') { any = true; const k = qLow(x.parts).slice(0, 2).join('.'); if (x.parts.length > 2 && keys.has(k)) out.add(k); else out.other = true; return; }
    for (const [k, v] of Object.entries(x)) if (k !== 'type' && v && typeof v === 'object') walk(v);
  };
  walk(e);
  out.none = !any;
  Q_SECTION_READS.set(e, out);
  return out;
}
const Q_LONG_PATHS = new WeakMap();
// Whether a condition has a path of three names or more: the ones that may go through a tabular section.
function qSectionReads(where) {
  if (!Q_LONG_PATHS.has(where)) { let any = false; qEachPath(where, (p) => { if (p.length > 2) any = true; }); Q_LONG_PATHS.set(where, any); }
  return Q_LONG_PATHS.get(where);
}

function qReads(q) {
  const byAlias = new Map(), loose = new Map();
  let unknown = false;
  const add = (alias, name) => {
    const a = String(alias).toLowerCase();
    if (byAlias.get(a) === '*') return;
    if (name === '*') { byAlias.set(a, '*'); return; }
    if (!byAlias.has(a)) byAlias.set(a, new Map());
    byAlias.get(a).set(String(name).toLowerCase(), String(name));
  };
  const walk = (e) => {
    if (!e || typeof e !== 'object') return;
    if (Array.isArray(e)) { e.forEach(walk); return; }
    if (e.type === 'RawExpression') { unknown = true; return; }
    if (e.type === 'CompoundIdentifier') {
      if (e.parts.length > 1) add(e.parts[0], e.parts[1]);
      loose.set(String(e.parts[0]).toLowerCase(), String(e.parts[0]));
      return;
    }
    if (e.type === 'Identifier') { loose.set(String(e.name).toLowerCase(), String(e.name)); return; }
    // КОЛИЧЕСТВО(*) counts rows: it reads no field.
    if (e.type === 'Aggregate' && e.expression && e.expression.type === 'Identifier' && e.expression.name === '*') return;
    // ЗНАЧЕНИЕ(Перечисление.Х.У), ТИП(Справочник.Х) and ССЫЛКА Документ.Х name metadata, not fields.
    if (e.type === 'FunctionCall' && /^(ЗНАЧЕНИЕ|VALUE|ТИП|TYPE)$/i.test(e.name)) return;
    if (e.type === 'BinaryOp' && e.operator === 'REFS') { walk(e.left); return; }
    for (const [k, v] of Object.entries(e)) if (k !== 'type') walk(v);
  };
  for (const f of q.fields || []) { if (typeof f.expression === 'string') unknown = true; else walk(f.expression); }
  walk([q.where, q.groupBy, q.having, q.orderBy, (q.from || []).flatMap((c) => (c.joins || []).map((j) => j.on))]);
  const outputs = new Set((q.fields || []).map((f) => f.alias).filter(Boolean).map((a) => String(a).toLowerCase()));
  const single = (q.from || []).length === 1 && !((q.from[0].joins || []).length);
  return { byAlias, loose, outputs, single, unknown };
}

// ИНДЕКСИРОВАТЬ ПО … УНИКАЛЬНО (8.5.1): the field sets no two rows may share.
function qUniqueSets(q) {
  const from = [q, ...(q.unions || []).map((u) => u.statement)].find((x) => x.indexBy || x.indexSets) || q;
  if (!from.indexUnique) return [];
  const sets = from.indexSets ? from.indexUnique.map((i) => from.indexSets[i]) : [from.indexBy];
  return sets.map((set) => set.map((n) => String(n).split('.').pop().toLowerCase()));
}
function qCheckUnique(table, set) {
  if (set.some((n) => !table.columns.some((c) => c.toLowerCase() === n))) throw new QueryUnsupported('Поле индекса ' + set.join(', '));
  const seen = new Set();
  for (const r of table.rows) {
    const k = set.map((n) => qValueKey(r.get(n))).join('\u0001');
    if (seen.has(k)) throw new QueryFailure('Дублирование ключей в уникальном индексе');
    seen.add(k);
  }
}

function qDistinctRows(rows) {
  const seen = new Set();
  return rows.filter((r) => { const k = [...r.values()].map(qValueKey).join('\u0001'); if (seen.has(k)) return false; seen.add(k); return true; });
}

function qNumberOf(v) {
  if (v.k === 'num') return Number(v.v);
  if (v.k === 'bool') return v.v ? 1 : 0;
  throw new QueryUnsupported('Не число: ' + (v.k === 'str' ? '"' + v.v + '"' : v.k));
}
function qTextOf(v) {
  if (v.k === 'str') return v.v;
  if (v.k === 'num') return String(v.v);
  if (v.k === 'mdenum') return v.text.split('.').pop();
  if (v.k === 'bool') return v.v ? 'Да' : 'Нет';
  if (v.k === 'undef' || v.k === 'null') return '';
  if (v.k === 'date') return v.v;
  if (v.uuid) return v.uuid;
  throw new QueryUnsupported('Не строка: ' + v.k);
}

const Q_MOMENT_FIELD = /^(моментвремени|pointintime)$/;
// A bound of a virtual table: a date, a МоментВремени, a Граница of either. { k: 'date', v, moment — the document,
// open — Включая said, shut — Исключая }; null — no bound, undefined — not one.
export function qEdge(v) {
  if (qIsNull(v) || v.k === 'undef') return null;
  if (v.edge) { const own = qEdge(v.edge.value); return own && { ...own, open: !v.edge.shut, shut: v.edge.shut }; }
  if (v.moment) return v.moment.date.k !== 'date' ? undefined : { ...v.moment.date, ...(v.moment.ref.k === 'mdenum' && !qEmptyRef(v.moment.ref) ? { moment: v.moment.ref } : {}) };
  return v.k !== 'date' ? undefined : /^00010101/.test(v.v) ? null : { ...v };
}

function qSameRef(a, b) { return a && b && a.k === 'mdenum' && b.k === 'mdenum' && canonRef(a.text) === canonRef(b.text); }

// The grouping and the РАЗЛИЧНЫЕ key of a value; strings as the base compares them (case, trailing blanks).
export function qValueKey(given) {
  const v = toTable(given);
  if (qIsNull(v)) return 'null';
  if (v.k === 'str') return 's' + v.v.replace(/\s+$/, '').toLowerCase();
  if (v.k === 'num') return 'n' + Number(v.v);
  if (v.k === 'mdenum') return 'r' + canonRef(v.text);
  if (v.k === 'date') return 'd' + v.v;
  if (v.k === 'bool') return 'b' + v.v;
  if (v.k === 'undef') return 'u';
  if (v.k === 'type') return 't' + v.name.toLowerCase();
  if (v.uuid) return 'i' + v.uuid;
  if (v.moment) return 'm' + v.moment.date.v + qValueKey(v.moment.ref);
  throw new QueryUnsupported('Значение вида ' + v.k + ' в группировке');
}

// Order of values of one kind; strings without regard to case and trailing blanks.
function qCompareValues(a, b) {
  a = toTable(a); b = toTable(b);
  if (a.k === 'num' && b.k === 'num') return Math.sign(Number(a.v) - Number(b.v));
  if (a.k === 'str' && b.k === 'str') return Q_ORDER.compare(a.v.trimEnd(), b.v.trimEnd());
  if (a.k === 'date' && b.k === 'date') return a.v < b.v ? -1 : a.v > b.v ? 1 : 0;
  if (a.k === 'bool' && b.k === 'bool') return Math.sign(+a.v - +b.v);
  if (a.k === 'mdenum' && b.k === 'mdenum') return canonRef(a.text) === canonRef(b.text) ? 0 : qEmptyRef(a) !== qEmptyRef(b) ? (qEmptyRef(a) ? -1 : 1) : qRecorderOrder(a, b);
  if (a.k === 'undef' && b.k === 'undef') return 0;
  if (a.uuid && b.uuid) return a.uuid < b.uuid ? -1 : a.uuid > b.uuid ? 1 : 0;
  if (a.moment && b.moment) return qCompareValues(a.moment.date, b.moment.date) || qCompareValues(a.moment.ref, b.moment.ref);
  if (a.k === 'type' && b.k === 'type') return Math.sign(a.name.toLowerCase().localeCompare(b.name.toLowerCase(), 'ru'));
  // Values of different types are not equal; their order is the kind's.
  const rank = (v) => ['undef', 'bool', 'num', 'date', 'str', 'mdenum', 'type'].indexOf(v.k);
  return Math.sign(rank(a) - rank(b)) || 1;
}
function qCompareForOrder(a, b) {
  if (qIsNull(a) || qIsNull(b)) return qIsNull(a) && qIsNull(b) ? 0 : qIsNull(a) ? -1 : 1;
  return qCompareValues(a, b);
}

export function qLikeRegex(pattern, escape) {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (escape && c === escape && i + 1 < pattern.length) { out += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); continue; }
    if (c === '%') out += '[\\s\\S]*';
    else if (c === '_') out += '[\\s\\S]';
    else if (c === '[') { const end = pattern.indexOf(']', i); if (end < 0) { out += '\\['; continue; } out += '[' + pattern.slice(i + 1, end).replace(/^\^/, '^').replace(/\\/g, '\\\\') + ']'; i = end; }
    else out += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + out + '$', 'i');
}

// Dates: YYYYMMDDhhmmss digits of the interpreter; computed in UTC.
function qDateOf(v) {
  if (v.k !== 'date') throw new QueryUnsupported('Не дата: ' + v.k);
  const d = String(v.v).padEnd(14, '0');
  return new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(8, 10), +d.slice(10, 12), +d.slice(12, 14)));
}
function qDateValue(t) {
  const p = (x, w = 2) => String(x).padStart(w, '0');
  return { k: 'date', v: p(t.getUTCFullYear(), 4) + p(t.getUTCMonth() + 1) + p(t.getUTCDate()) + p(t.getUTCHours()) + p(t.getUTCMinutes()) + p(t.getUTCSeconds()) };
}
export const qEmptyRef = (v) => /\.(пустаяссылка|emptyref)$/i.test(v.text || '');
function qDecadeStart(v) { const t = qDateOf(v), d = t.getUTCDate(); return qDateValue(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), d > 20 ? 21 : d > 10 ? 11 : 1))); }
function qDecadeNext(v) { const t = qDateOf(v), d = t.getUTCDate(); return qDateValue(new Date(d > 20 ? Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1) : Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), d + 10))); }
function qDatePart(t, name) {
  switch (name) {
    case 'ГОД': case 'YEAR': return t.getUTCFullYear();
    case 'КВАРТАЛ': case 'QUARTER': return Math.floor(t.getUTCMonth() / 3) + 1;
    case 'МЕСЯЦ': case 'MONTH': return t.getUTCMonth() + 1;
    case 'ДЕНЬ': case 'DAY': return t.getUTCDate();
    // The first week holds the 1st of January, whatever day it is.
    case 'НЕДЕЛЯ': case 'WEEK': { const y = Date.UTC(t.getUTCFullYear(), 0, 1); return Math.floor((Math.floor((t - y) / 86400000) + (new Date(y).getUTCDay() + 6) % 7) / 7) + 1; }
    case 'ДЕНЬГОДА': case 'DAYOFYEAR': return Math.floor((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000) + 1;
    case 'ДЕНЬНЕДЕЛИ': case 'WEEKDAY': return ((t.getUTCDay() + 6) % 7) + 1;
    case 'ЧАС': case 'HOUR': return t.getUTCHours();
    case 'МИНУТА': case 'MINUTE': return t.getUTCMinutes();
    default: return t.getUTCSeconds();
  }
}
const qPERIODS = { 'СЕКУНДА': 's', 'SECOND': 's', 'МИНУТА': 'mi', 'MINUTE': 'mi', 'ЧАС': 'h', 'HOUR': 'h', 'ДЕНЬ': 'd', 'DAY': 'd', 'НЕДЕЛЯ': 'w', 'WEEK': 'w',
  'МЕСЯЦ': 'm', 'MONTH': 'm', 'КВАРТАЛ': 'q', 'QUARTER': 'q', 'ГОД': 'y', 'YEAR': 'y', 'ДЕКАДА': 'dec', 'TENDAYS': 'dec', 'ПОЛУГОДИЕ': 'hy', 'HALFYEAR': 'hy' };
function qPeriodOf(word) { const p = qPERIODS[word]; if (!p) throw new QueryUnsupported('Период ' + word); return p; }
function qPeriodEdge(t, word, begin) {
  const p = qPeriodOf(word);
  const y = t.getUTCFullYear(), m = t.getUTCMonth(), d = t.getUTCDate();
  let start;
  if (p === 's') start = Date.UTC(y, m, d, t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds());
  else if (p === 'mi') start = Date.UTC(y, m, d, t.getUTCHours(), t.getUTCMinutes());
  else if (p === 'h') start = Date.UTC(y, m, d, t.getUTCHours());
  else if (p === 'd') start = Date.UTC(y, m, d);
  else if (p === 'w') start = Date.UTC(y, m, d - ((t.getUTCDay() + 6) % 7));
  else if (p === 'dec') start = Date.UTC(y, m, d <= 10 ? 1 : d <= 20 ? 11 : 21);
  else if (p === 'm') start = Date.UTC(y, m, 1);
  else if (p === 'q') start = Date.UTC(y, m - (m % 3), 1);
  else if (p === 'hy') start = Date.UTC(y, m < 6 ? 0 : 6, 1);
  else start = Date.UTC(y, 0, 1);
  if (begin) return qDateValue(new Date(start));
  const s = new Date(start);
  const next = p === 's' ? start + 1000 : p === 'mi' ? start + 60000 : p === 'h' ? start + 3600000 : p === 'd' ? start + 86400000 : p === 'w' ? start + 7 * 86400000
    : p === 'dec' ? (s.getUTCDate() === 21 ? Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 1, 1) : start + 10 * 86400000)
    : Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + (p === 'm' ? 1 : p === 'q' ? 3 : p === 'hy' ? 6 : 12), 1);
  return qDateValue(new Date(next - 1000));
}
function qAddPeriod(t, word, n) {
  const p = qPeriodOf(word);
  const step = { s: 1000, mi: 60000, h: 3600000, d: 86400000, w: 7 * 86400000, dec: 10 * 86400000 }[p];
  if (step) return qDateValue(new Date(t.getTime() + n * step));
  const months = { m: 1, q: 3, hy: 6, y: 12 }[p];
  if (!months) throw new QueryUnsupported('ДОБАВИТЬКДАТЕ ' + word);
  const r = new Date(t);
  const day = r.getUTCDate();
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + n * months);
  const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(day, last));
  return qDateValue(r);
}
function qDateDiff(a, b, word) {
  const p = qPeriodOf(word);
  const step = { s: 1000, mi: 60000, h: 3600000, d: 86400000 }[p];
  if (step) {
    const edge = (t) => (p === 'd' ? Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()) : p === 'h' ? Math.floor(t.getTime() / 3600000) * 3600000 : p === 'mi' ? Math.floor(t.getTime() / 60000) * 60000 : t.getTime());
    return Math.round((edge(b) - edge(a)) / step);
  }
  const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  if (p === 'm') return months;
  if (p === 'q') return (b.getUTCFullYear() * 4 + Math.floor(b.getUTCMonth() / 3)) - (a.getUTCFullYear() * 4 + Math.floor(a.getUTCMonth() / 3));
  if (p === 'y') return b.getUTCFullYear() - a.getUTCFullYear();
  throw new QueryUnsupported('РАЗНОСТЬДАТ ' + word);
}
