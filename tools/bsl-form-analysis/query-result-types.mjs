// The columns of a query's result with their value types, from the
// configuration's metadata: what Запрос.Выполнить().Выгрузить() gives a value
// table, read before the query runs. The tree is the query designer's
// (BslQueryBuilderCore.parseSdbl); the types are the dump's spellings
// ('cfg:CatalogRef.X', 'xs:string') with qualifiers.
//
//   queryResultColumns(text, meta, params) -> [{ name, types, quals }] | null
//     meta: { core, object(dir, name) -> objectMeta | null, register(dir, name) -> parseRegisterMeta | null }
//     params: Map lower name -> { types, quals } (the query's parameters as the code set them)
//   A type the analysis cannot tell leaves the column's types empty: the column
//   is there, its type is not stated.
import { parseRegisterMeta } from './object-meta.mjs';
import { mdProperty } from './metadata.mjs';
import { columnPath, presentedPath } from './bsl-names.mjs';
import { sdblCore } from './bsl-query-schema.mjs';

const QR_MOMENT = { types: ['v8:PointInTime'], quals: null };
// The tables of a query by their first name (Справочник.X and Catalog.X).
const QR_TABLES = {
  'справочник': ['Catalogs', 'CatalogRef'], 'catalog': ['Catalogs', 'CatalogRef'],
  'документ': ['Documents', 'DocumentRef'], 'document': ['Documents', 'DocumentRef'],
  'перечисление': ['Enums', 'EnumRef'], 'enum': ['Enums', 'EnumRef'],
  'планвидовхарактеристик': ['ChartsOfCharacteristicTypes', 'ChartOfCharacteristicTypesRef'], 'chartofcharacteristictypes': ['ChartsOfCharacteristicTypes', 'ChartOfCharacteristicTypesRef'],
  'плансчетов': ['ChartsOfAccounts', 'ChartOfAccountsRef'], 'chartofaccounts': ['ChartsOfAccounts', 'ChartOfAccountsRef'],
  'планвидоврасчета': ['ChartsOfCalculationTypes', 'ChartOfCalculationTypesRef'], 'chartofcalculationtypes': ['ChartsOfCalculationTypes', 'ChartOfCalculationTypesRef'],
  'планобмена': ['ExchangePlans', 'ExchangePlanRef'], 'exchangeplan': ['ExchangePlans', 'ExchangePlanRef'],
  'бизнеспроцесс': ['BusinessProcesses', 'BusinessProcessRef'], 'businessprocess': ['BusinessProcesses', 'BusinessProcessRef'],
  'задача': ['Tasks', 'TaskRef'], 'task': ['Tasks', 'TaskRef'],
  'регистрсведений': ['InformationRegisters'], 'informationregister': ['InformationRegisters'],
  'регистрнакопления': ['AccumulationRegisters'], 'accumulationregister': ['AccumulationRegisters'],
  'регистрбухгалтерии': ['AccountingRegisters'], 'accountingregister': ['AccountingRegisters'],
  'регистррасчета': ['CalculationRegisters'], 'calculationregister': ['CalculationRegisters'],
};
const QR_REF_DIRS = Object.fromEntries(Object.values(QR_TABLES).filter((t) => t[1]).map((t) => [t[1], t[0]]));

const QR_STR = { types: ['xs:string'], quals: null };
const QR_NUM = { types: ['xs:decimal'], quals: null };
const QR_LINE = { types: ['xs:decimal'], quals: { num: { digits: 9, frac: 0, nonNegative: false } } };
const QR_BOOL = { types: ['xs:boolean'], quals: null };
const QR_DATE = { types: ['xs:dateTime'], quals: null };
const QR_NONE = { types: [], quals: null };
// NULL and НЕОПРЕДЕЛЕНО: no type of their own; a column of НЕОПРЕДЕЛЕНО takes nothing else, one of NULL is of the type Null (checked in 1C 8.3.27).
const QR_EMPTY = { types: [], quals: null, empty: true };
const QR_UNDEF = { types: [], quals: null, empty: true, undef: true };
const qrEmptiness = (t) => ({ ...(t.empty ? { empty: true } : {}), ...(t.undef ? { undef: true } : {}) });
const qrRef = (kind, name) => ({ types: ['cfg:' + kind + '.' + name], quals: null });

// The fields of a period of a virtual table of turnovers.
const QR_PERIODS = ['период', 'периодсекунда', 'периодминута', 'периодчас', 'периоддень', 'периоднеделя', 'периоддекада', 'периодмесяц',
  'периодквартал', 'периодполугодие', 'периодгод', 'period', 'secondperiod', 'minuteperiod', 'hourperiod', 'dayperiod', 'weekperiod',
  'tendaysperiod', 'monthperiod', 'quarterperiod', 'halfyearperiod', 'yearperiod'];
// A resource of a virtual table: its name and one of these.
const QR_SUFFIXES = ['НачальныйРазвернутыйОстатокДт', 'НачальныйРазвернутыйОстатокКт', 'КонечныйРазвернутыйОстатокДт', 'КонечныйРазвернутыйОстатокКт',
  'РазвернутыйОстатокДт', 'РазвернутыйОстатокКт', 'НачальныйОстатокДт', 'НачальныйОстатокКт', 'КонечныйОстатокДт', 'КонечныйОстатокКт',
  'НачальныйОстаток', 'КонечныйОстаток', 'ОстатокДт', 'ОстатокКт', 'ОборотДт', 'ОборотКт', 'Остаток', 'Оборот', 'Приход', 'Расход',
  'OpeningSplittedBalanceDr', 'OpeningSplittedBalanceCr', 'ClosingSplittedBalanceDr', 'ClosingSplittedBalanceCr', 'OpeningBalanceDr', 'OpeningBalanceCr',
  'ClosingBalanceDr', 'ClosingBalanceCr', 'OpeningBalance', 'ClosingBalance', 'BalanceDr', 'BalanceCr', 'TurnoverDr', 'TurnoverCr', 'Balance', 'Turnover', 'Receipt', 'Expense'];

// The metadata a query's types come from, over a configuration index.
export function queryTypeMeta(index) {
  const read = (rel) => { for (const owner of ['', ...index.source.extensions]) { const t = index.source.read(owner, rel); if (t) return t; } return null; };
  const registers = new Map(), objects = new Map();
  const typeOf = (path) => { const td = mdProperty(index.source, { k: 'md', path }, 'тип', false); return td && !td.widthless ? dosXmlTypes(td) : null; };
  // Характеристика.X is the types of the values of its chart.
  const named = (list) => (list || []).map((a) => {
    const chart = (a.types || []).map((t) => /^cfg:Characteristic\.(.+)$/.exec(t)).find(Boolean), own = chart && typeOf(['ChartsOfCharacteristicTypes', chart[1]]);
    return own ? { ...a, types: [...a.types.filter((t) => !t.startsWith('cfg:Characteristic.')), ...own.types], quals: own.quals || a.quals } : a;
  });
  return index.queryTypeMeta ||= {
    core: sdblCore(),
    object: (dir, name) => {
      const key = dir + '/' + String(name).toLowerCase();
      if (!objects.has(key)) { const m = index.objectMeta(dir, name); objects.set(key, m && { ...m, attributes: named(m.attributes), tabular: (m.tabular || []).map((t) => ({ ...t, attributes: named(t.attributes) })) }); }
      return objects.get(key);
    },
    constant: (name) => typeOf(['Constants', name]),
    register: (dir, name) => {
      const key = dir + '/' + String(name).toLowerCase();
      if (!registers.has(key)) {
        const m = parseRegisterMeta(read(dir + '/' + name + '.xml'), dir, read);
        registers.set(key, m && { ...m, dims: named(m.dims), resources: named(m.resources), attrs: named(m.attrs), recorder: typeOf([dir, name, 'СтандартныеРеквизиты', 'Регистратор']) });
      }
      return registers.get(key);
    },
  };
}

// The union of value types: every type of each; qualifiers of the widest.
export function unionTypes(list) {
  const types = [];
  let quals = null, partial = false;
  for (const t of list) {
    if (!t) continue;
    if (qrPartial(t)) partial = true;
    for (const x of t.types) if (!types.includes(x)) types.push(x);
    if (!t.quals) continue;
    quals = quals ? { ...quals } : {};
    const q = t.quals;
    if (q.str) quals.str = !quals.str ? q.str : { length: quals.str.length === 0 || q.str.length === 0 ? 0 : Math.max(quals.str.length, q.str.length), fixed: false };
    if (q.num) quals.num = !quals.num ? q.num : { digits: Math.max(quals.num.digits, q.num.digits), frac: Math.max(quals.num.frac, q.num.frac), nonNegative: quals.num.nonNegative && q.num.nonNegative };
    if (q.date) quals.date = !quals.date || quals.date === q.date ? q.date : 'DateTime';
  }
  const none = !types.length && !partial && list.some(Boolean);
  return { types, quals, ...(partial ? { partial } : none ? { empty: true, ...(list.some((t) => t && t.undef) ? { undef: true } : {}) } : {}) };
}
// Some of its types are not known: nothing at all is, or a branch of it. НЕОПРЕДЕЛЕНО and NULL add no type.
export const qrPartial = (t) => !!t.partial || (!t.types.length && !t.empty);

const qrTyped = (a) => a ? { types: a.types || [], quals: a.quals || null } : QR_NONE;
const qrLower = (s) => String(s || '').toLowerCase();

export function queryResultColumns(text, meta, params = new Map()) {
  const all = queryPackageColumns(text, meta, params);
  return all && (all.results.findLast((x) => x && !x.into)?.columns ?? null);
}

// The same of every query of a package: { results: [{ into, columns } | null], temps: Map lower name -> columns }.
// temps: the columns of the temporary tables the manager already has. A column whose types are not all known is `partial`.
export function queryPackageColumns(text, meta, params = new Map(), temps = new Map()) {
  const core = meta && meta.core;
  if (!core || !core.parseSdbl) return null;
  let pkg;
  // A tree already parsed, its names made Russian (russianQuery).
  try { pkg = text && typeof text === 'object' ? text : core.parseSdbl(String(text || '')); } catch { return null; }
  const results = ((pkg && pkg.queries) || []).map((q) => {
    if (!q || q.type !== 'Select') return null;
    const columns = qrSelectColumns(q, meta, params, temps), into = q.into ? qrLower(q.into) : '';
    if (into) temps.set(into, columns);
    return { into, columns };
  });
  return { results, temps };
}

// The columns of a statement: the names of its first query, the types of all.
function qrSelectColumns(q, meta, params, temps) {
  const own = qrStatementColumns(q, meta, params, temps);
  for (const u of q.unions || []) {
    const query = u.query || u.statement, other = query ? qrStatementColumns(query, meta, params, temps) : [];
    own.forEach((c, i) => { if (other[i]) Object.assign(c, unionTypes([c, other[i]]), { name: c.name }); });
  }
  return own;
}

/** The names of the selected fields, given: true — by КАК. A given name stands, then the first field with a free name keeps it, the
 *  others get the first free number, after the names of all the fields are known (checked in 1C 8.3.27). */
export function qrFieldNames(fields) {
  const taken = new Set(fields.filter((f) => f.given).map((f) => qrLower(f.name)));
  const own = fields.map((f) => { if (f.given) return true; const l = qrLower(f.name); return !taken.has(l) && !!taken.add(l); });
  return fields.map((f, i) => {
    let name = f.name, n = 0;
    if (!own[i]) { while (taken.has(qrLower(name))) name = f.name + (++n); taken.add(qrLower(name)); }
    return name;
  });
}

function qrStatementColumns(q, meta, params, temps) {
  const scope = new QueryScope(meta, params, temps);
  for (const c of q.from || []) scope.addFrom(c);
  let generated = 0;
  const all = scope.expanded(q.fields || []), stars = all.map((f) => scope.starOf(f));
  const plainNames = qrFieldNames(all.map((f, i) => (stars[i] ? { name: '*' + i } : { name: f.alias || scope.autoName(f.expression) || 'Поле' + (++generated), given: !!f.alias && !f.ofStar })));
  return all.map((f, i) => {
    // The star of a table of the configuration: its fields are known by name only (field).
    const star = stars[i];
    if (star) return { name: '*', types: [], quals: null, partial: true, field: (n) => { for (const [, s] of star) { const t = s.field(n); if (t) return t; } return null; } };
    const name = plainNames[i];
    const t = typeof f.expression === 'string' ? QR_NONE : scope.type(f.expression);
    return { name, types: t.types, quals: t.quals, ...(qrPartial(t) ? { partial: true } : qrEmptiness(t)) };
  });
}

class QueryScope {
  constructor(meta, params, temps) {
    this.meta = meta;
    this.params = params;
    this.temps = temps;
    // alias lower -> { fields(name) -> type | null }
    this.sources = new Map();
  }

  addFrom(c) {
    if (!c || !c.source) return;
    const src = c.source;
    if (src.type === 'JoinedTable') for (const x of src.clauses || []) this.addFrom(x);
    else this.add(c.alias, src);
    for (const j of c.joins || []) {
      if (j.source && j.source.type === 'JoinedTable') for (const x of j.source.clauses || []) this.addFrom(x);
      else this.add(j.alias, j.source);
    }
  }

  add(alias, src) {
    let source = null;
    let own = '';
    if (src.type === 'Subquery') {
      const cols = qrSelectColumns(src.query, this.meta, this.params, this.temps);
      source = qrColumnSource(cols);
    } else if (src.type === 'Table') {
      const name = String(src.name || '');
      own = name.split('.').length === 1 ? name.replace(/^&/, '') : name.split('.')[1];
      // ИЗ &Таблица: a value table the code passes, qrTyped by its columns.
      const passed = name.startsWith('&') ? this.params.get(qrLower(name.slice(1))) : null;
      source = passed ? (passed.columns ? qrColumnSource(passed.columns) : null)
        : this.temps.has(qrLower(name)) ? qrColumnSource(this.temps.get(qrLower(name))) : this.table(name);
    }
    if (!source) source = { field: () => null };
    this.sources.set(qrLower(alias || own), source);
  }

  // The sources a star takes the fields of; null for any other field.
  starOf(f) {
    const e = f.expression, star = e && (e.type === 'Identifier' ? e.name === '*' : e.type === 'CompoundIdentifier' && e.parts[e.parts.length - 1] === '*');
    if (!star) return null;
    return e.type === 'Identifier' ? [...this.sources] : [...this.sources].filter(([alias]) => e.parts.length === 2 && alias === qrLower(e.parts[0]));
  }

  // ВЫБРАТЬ *, Т.*: the columns of the queries and temporary tables of ИЗ; the star of a table of the configuration stays.
  expanded(fields) {
    return fields.flatMap((f) => {
      const from = this.starOf(f);
      if (!from) return [f];
      if (!from.length || from.some(([, s]) => !s.columns)) return [f];
      return from.flatMap(([alias, s]) => s.columns.map((c) => ({ expression: { type: 'CompoundIdentifier', parts: [alias, c.name] }, alias: c.name, ofStar: true })));
    });
  }

  // A table of the configuration: an object, its tabular section, a register and its virtual tables.
  table(name) {
    const parts = name.split('.');
    // Константы — a field for each constant; Константа.X — Значение.
    if (/^(константы|constants|константа|constant)$/i.test(parts[0]) && this.meta.constant) return { field: (n) => (parts.length < 2 ? this.meta.constant(n) : n === 'значение' || n === 'value' ? this.meta.constant(parts[1]) : null) };
    const t = QR_TABLES[qrLower(parts[0])];
    if (!t || parts.length < 2) return null;
    const [dir, refKind] = t;
    if (refKind) {
      const m = this.meta.object(dir, parts[1]);
      if (!m) return null;
      const self = qrRef(refKind, m.name || parts[1]);
      if (parts.length >= 3) {
        const section = (m.tabular || []).find((x) => qrLower(x.name) === qrLower(parts[2]));
        if (!section) return null;
        return { field: (n) => n === 'ссылка' || n === 'ref' ? self : n === 'номерстроки' || n === 'linenumber' ? QR_NUM : qrTypedOf(section.attributes, n) };
      }
      return { field: (n) => qrObjectField(m, dir, self, n) };
    }
    const r = this.meta.register(dir, parts[1]);
    if (!r) return null;
    return { field: (n) => qrRegisterField(r, n) };
  }

  // The name a column without КАК gets: its path past the source's alias.
  autoName(e) {
    if (!e || typeof e === 'string') return '';
    if (e.type === 'Identifier' || e.type === 'Parameter') return e.name;
    if (e.type === 'CompoundIdentifier') {
      const parts = e.parts.slice();
      if (parts.length > 1 && this.sources.has(qrLower(parts[0]))) parts.shift();
      return columnPath(parts);
    }
    if (presentedPath(e)) return this.autoName(presentedPath(e)) + 'Представление';
    if (e.type === 'MemberAccess') { const b = this.autoName(e.expression); return b ? b + e.member : ''; }
    if (e.type === 'Aggregate' && e.aggregateType !== 'Count') return this.autoName(e.expression);
    if (e.type === 'AnnotatedExpression' || e.type === 'TableProjection') return this.autoName(e.expression);
    return '';
  }

  // The value type of a path: Т.Поле.Реквизит (a source's alias first, else the one source's field).
  path(parts) {
    let t = null;
    let rest = parts;
    if (parts.length > 1 && this.sources.has(qrLower(parts[0]))) {
      t = this.sources.get(qrLower(parts[0])).field(qrLower(parts[1]));
      rest = parts.slice(2);
    } else if (this.sources.size === 1) {
      t = [...this.sources.values()][0].field(qrLower(parts[0]));
      rest = parts.slice(1);
    } else {
      for (const s of this.sources.values()) { t = s.field(qrLower(parts[0])); if (t) break; }
      rest = parts.slice(1);
    }
    for (const p of rest) { if (!t) return QR_NONE; t = this.member(t, p); }
    return t || QR_NONE;
  }

  // A field of a reference: the attribute of each object the type names.
  member(t, name) {
    const out = [];
    for (const type of t.types) {
      const m = /^cfg:(\w+Ref)\.(.+)$/.exec(type);
      const dir = m && QR_REF_DIRS[m[1]];
      const om = dir && this.meta.object(dir, m[2]);
      const f = om && qrObjectField(om, dir, qrRef(m[1], m[2]), qrLower(name));
      if (f) out.push(f);
    }
    if (!out.length) return QR_NONE;
    const all = unionTypes(out);
    return qrPartial(t) ? { ...all, partial: true } : all;
  }

  type(e) {
    if (!e || typeof e === 'string') return QR_NONE;
    switch (e.type) {
      case 'Literal':
        return e.valueType === 'string' ? !e.value ? { types: ['xs:string'], quals: { str: { length: 1, fixed: false } } } : { types: ['xs:string'], quals: { str: { length: String(e.value || '').length, fixed: false } } }
          : e.valueType === 'number' ? QR_NUM : e.valueType === 'boolean' ? QR_BOOL : e.valueType === 'date' ? QR_DATE : /^(null|undefined)$/.test(e.valueType) ? (e.valueType === 'undefined' || (e.raw && !/^null$/i.test(e.raw)) ? QR_UNDEF : QR_EMPTY) : QR_NONE;
      case 'Identifier': return this.path([e.name]);
      case 'CompoundIdentifier': return this.path(e.parts);
      case 'MemberAccess': return this.member(this.type(e.expression), e.member);
      case 'Parameter': return this.params.get(qrLower(e.name)) || QR_NONE;
      case 'AnnotatedExpression': return this.type(e.expression);
      case 'Aggregate': return e.aggregateType === 'Min' || e.aggregateType === 'Max' ? this.type(e.expression) : QR_NUM;
      case 'CaseWhen': return unionTypes([...e.cases.map((c) => this.type(c.then)), e.else ? this.type(e.else) : null]);
      case 'In': case 'Between': case 'Like': return QR_BOOL;
      case 'UnaryOp': return /^(НЕ|NOT)$/i.test(e.operator) ? QR_BOOL : QR_NUM;
      case 'BinaryOp': {
        if (/^(=|<>|<|>|<=|>=|И|ИЛИ|AND|OR|ПОДОБНО|LIKE|ЕСТЬ|IS|ССЫЛКА|REFS)$/i.test(e.operator)) return QR_BOOL;
        if (e.operator === '+') {
          const l = this.type(e.left), r = this.type(e.right);
          if (l.types.length === 1 && l.types[0] === 'xs:string' && r.types.every((x) => x === 'xs:string')) {
            const len = (t) => t.quals && t.quals.str ? t.quals.str.length : 0;
            return { types: ['xs:string'], quals: len(l) && len(r) ? { str: { length: len(l) + len(r), fixed: false } } : null };
          }
        }
        return QR_NUM;
      }
      case 'FunctionCall': return this.call(e);
      default: return QR_NONE;
    }
  }

  call(e) {
    const name = String(e.name || '').toUpperCase();
    const args = e.args || [];
    switch (name) {
      case 'ЗНАЧЕНИЕ': case 'VALUE': {
        const p = args[0] && args[0].type === 'CompoundIdentifier' ? args[0].parts : null;
        const t = p && QR_TABLES[qrLower(p[0])], own = p && { 'виддвижениянакопления': 'v8:AccumulationRecordType', 'accumulationrecordtype': 'v8:AccumulationRecordType', 'виддвижениябухгалтерии': 'v8:AccountingRecordType', 'accountingrecordtype': 'v8:AccountingRecordType' }[qrLower(p[0])];
        if (own) return { types: [own], quals: null };
        return t && t[1] ? qrRef(t[1], p[1]) : QR_NONE;
      }
      case 'ВЫРАЗИТЬ': case 'CAST': return qrCastType(args[1]);
      case 'ЕСТЬNULL': case 'ISNULL': return unionTypes(args.map((a) => this.type(a)));
      case 'МАКСИМУМ': case 'MAX': case 'МИНИМУМ': case 'MIN': return this.type(args[0]);
      case 'АВТОНОМЕРЗАПИСИ': case 'RECORDAUTONUMBER':
      case 'СУММА': case 'SUM': case 'СРЕДНЕЕ': case 'AVG': case 'КОЛИЧЕСТВО': case 'COUNT':
      case 'ГОД': case 'YEAR': case 'КВАРТАЛ': case 'QUARTER': case 'МЕСЯЦ': case 'MONTH': case 'ДЕНЬГОДА': case 'DAYOFYEAR':
      case 'ДЕНЬ': case 'DAY': case 'НЕДЕЛЯ': case 'WEEK': case 'ДЕНЬНЕДЕЛИ': case 'WEEKDAY': case 'ЧАС': case 'HOUR':
      case 'МИНУТА': case 'MINUTE': case 'СЕКУНДА': case 'SECOND': case 'РАЗНОСТЬДАТ': case 'DATEDIFF': case 'ДЛИНАСТРОКИ': case 'STRINGLENGTH':
      case 'ОКР': case 'ROUND': case 'ЦЕЛ': case 'INT': case 'РАЗМЕРХРАНИМЫХДАННЫХ': case 'STOREDDATASIZE': case 'СТРНАЙТИ': case 'STRFIND':
        return QR_NUM;
      case 'НАЧАЛОПЕРИОДА': case 'BEGINOFPERIOD': case 'КОНЕЦПЕРИОДА': case 'ENDOFPERIOD': case 'ДОБАВИТЬКДАТЕ': case 'DATEADD':
      case 'ДАТАВРЕМЯ': case 'DATETIME':
        return QR_DATE;
      case 'ПРЕДСТАВЛЕНИЕ': case 'PRESENTATION': case 'ПРЕДСТАВЛЕНИЕССЫЛКИ': case 'REFPRESENTATION': case 'ПОДСТРОКА': case 'SUBSTRING':
      case 'ВРЕГ': case 'UPPER': case 'НРЕГ': case 'LOWER': case 'СОКРЛ': case 'TRIMSTART': case 'СОКРП': case 'TRIMEND': case 'СОКРЛП': case 'TRIMALL':
      case 'ЛЕВ': case 'LEFT': case 'ПРАВ': case 'RIGHT': case 'СТРЗАМЕНИТЬ': case 'STRREPLACE':
        return QR_STR;
      case 'ТИПЗНАЧЕНИЯ': case 'VALUETYPE': case 'ТИП': case 'TYPE': return { types: ['v8:Type'], quals: null };
      case 'УНИКАЛЬНЫЙИДЕНТИФИКАТОР': case 'UUID': return { types: ['v8:UUID'], quals: null };
      default: return QR_NONE;
    }
  }
}

function qrTypedOf(list, n) {
  const a = (list || []).find((x) => qrLower(x.name) === n);
  return a ? qrTyped(a) : null;
}

// A column by its name: its own, else a field of the table whose star is among the columns.
export function qrColumnNamed(cols, name) {
  const n = qrLower(name), own = (cols || []).find((x) => qrLower(x.name) === n);
  if (own) return own;
  for (const c of cols || []) { const t = c.field && c.field(n); if (t) return { name, ...t }; }
  return null;
}

function qrColumnSource(cols) {
  return { ...(cols && !cols.some((c) => c.name === '*') ? { columns: cols } : {}), field: (n) => { const c = qrColumnNamed(cols, n); return c ? { types: c.types, quals: c.quals, ...(qrPartial(c) ? { partial: true } : qrEmptiness(c)) } : null; } };
}

// A field of an object's table: an attribute (standard ones among them), a tabular section, Представление.
function qrObjectField(m, dir, self, n) {
  const a = qrTypedOf(m.attributes, n);
  if (a) return a;
  if (n === 'ссылка' || n === 'ref') return self;
  if (n === 'представление' || n === 'presentation' || n === 'имяпредопределенныхданных' || n === 'predefineddataname') return QR_STR;
  if (n === 'предопределенный' || n === 'predefined' || n === 'пометкаудаления' || n === 'deletionmark') return QR_BOOL;
  if ((dir === 'Documents' || dir === 'BusinessProcesses' || dir === 'Tasks') && (n === 'моментвремени' || n === 'pointintime')) return QR_MOMENT;
  if (dir === 'Enums' && (n === 'порядок' || n === 'order')) return QR_NUM;
  if ((m.tabular || []).some((x) => qrLower(x.name) === n)) return QR_NONE;
  return null;
}

// A field of a register's table: a dimension, a resource with the suffix of a
// virtual table, an attribute, the period and the recorder.
function qrRegisterField(r, n) {
  const own = qrTypedOf(r.dims, n) || qrTypedOf(r.attrs, n);
  if (own) return own;
  const resource = qrTypedOf(r.resources, n);
  if (resource) return resource;
  for (const s of QR_SUFFIXES) {
    const l = s.toLowerCase();
    if (n.length > l.length && n.endsWith(l)) {
      const res = qrTypedOf(r.resources, n.slice(0, -l.length));
      if (res) return res;
    }
  }
  // An accounting register's dimension or account of a side (СчетДт, ОрганизацияКт, СубконтоДт1).
  const side = /^(.+?)(дт|кт|dr|cr)(\d*)$/.exec(n);
  if (side) {
    const d = qrTypedOf(r.dims, side[1]);
    if (d) return d;
    if ((side[1] === 'счет' || side[1] === 'account') && r.chartOfAccounts) return qrRef('ChartOfAccountsRef', r.chartOfAccounts);
  }
  if ((n === 'счет' || n === 'account') && r.chartOfAccounts) return qrRef('ChartOfAccountsRef', r.chartOfAccounts);
  if (QR_PERIODS.includes(n)) return QR_DATE;
  if (n === 'номерстроки' || n === 'linenumber') return QR_LINE;
  if (n === 'активность' || n === 'active') return QR_BOOL;
  if (n === 'виддвижения' || n === 'recordtype') return { types: [r.kind === 'AccountingRegisters' ? 'v8:AccountingRecordType' : 'v8:AccumulationRecordType'], quals: null };
  if (n === 'регистратор' || n === 'recorder') return r.recorder || QR_NONE;
  if (n === 'моментвремени' || n === 'pointintime') return QR_MOMENT;
  return null;
}

// The type ВЫРАЗИТЬ names: Строка(10), Число(15, 2), Дата, Булево, Справочник.Имя.
function qrCastType(t) {
  if (!t) return QR_NONE;
  const name = t.type === 'FunctionCall' ? String(t.name) : t.type === 'Identifier' ? t.name : t.type === 'CompoundIdentifier' ? t.parts.join('.') : '';
  const nums = t.type === 'FunctionCall' ? (t.args || []).map((a) => (a && a.type === 'Literal' ? Number(a.value) : 0)) : [];
  const l = qrLower(name);
  if (l === 'строка' || l === 'string') return { types: ['xs:string'], quals: { str: { length: nums[0] || 0, fixed: false } } };
  if (l === 'число' || l === 'number') return { types: ['xs:decimal'], quals: null }; // 1C 8.3.27 and 8.5.4 round the value and give the column no precision
  if (l === 'дата' || l === 'date') return QR_DATE;
  if (l === 'булево' || l === 'boolean') return QR_BOOL;
  const parts = name.split('.');
  const kind = QR_TABLES[qrLower(parts[0])];
  return kind && kind[1] && parts[1] ? qrRef(kind[1], parts[1]) : QR_NONE;
}

// ---------------------------------------------------------------- spellings

const QR_XML_REF_RU = {
  CatalogRef: 'СправочникСсылка', DocumentRef: 'ДокументСсылка', EnumRef: 'ПеречислениеСсылка',
  ChartOfCharacteristicTypesRef: 'ПланВидовХарактеристикСсылка', ChartOfAccountsRef: 'ПланСчетовСсылка',
  ChartOfCalculationTypesRef: 'ПланВидовРасчетаСсылка', BusinessProcessRef: 'БизнесПроцессСсылка', TaskRef: 'ЗадачаСсылка',
  ExchangePlanRef: 'ПланОбменаСсылка',
};
const QR_XML_SIMPLE_RU = { 'xs:string': 'Строка', 'xs:decimal': 'Число', 'xs:boolean': 'Булево', 'xs:dateTime': 'Дата', 'v8:UUID': 'УникальныйИдентификатор', 'v8:PointInTime': 'МоментВремени',
  'v8:ValueStorage': 'ХранилищеЗначения', 'v8:Type': 'Тип', 'v8:TypeDescription': 'ОписаниеТипов', 'xs:base64Binary': 'ДвоичныеДанные', 'v8:AccumulationRecordType': 'ВидДвиженияНакопления', 'v8:AccountingRecordType': 'ВидДвиженияБухгалтерии' };

// A type of the dump ('cfg:CatalogRef.X', 'xs:string') as the code names it (СправочникСсылка.X, Строка); '' when it has no name.
export function typeName(xml) {
  const m = /^cfg:(\w+)\.(.+)$/.exec(xml);
  if (m) return QR_XML_REF_RU[m[1]] ? QR_XML_REF_RU[m[1]] + '.' + m[2] : '';
  return QR_XML_SIMPLE_RU[xml] || '';
}

// A column's types as the analysis' type description: { k: 'typedesc', types, text, q }.
export function typeDescriptionOf(t) {
  const types = (t.types || []).map(typeName).filter(Boolean);
  const q = {};
  if (t.quals && t.quals.num) q.num = t.quals.num;
  if (t.quals && t.quals.str) q.str = t.quals.str;
  if (t.quals && t.quals.date) q.date = t.quals.date;
  return { k: 'typedesc', types, text: types.length ? types.join(', ') : 'Произвольный', ...(Object.keys(q).length ? { q } : {}) };
}

// The types of the query's parameters as the code set them: { types, quals } or a table's { columns }.
const DOS_PLURAL_REF = { справочники: 'CatalogRef', документы: 'DocumentRef', перечисления: 'EnumRef', планывидовхарактеристик: 'ChartOfCharacteristicTypesRef',
  планысчетов: 'ChartOfAccountsRef', планывидоврасчета: 'ChartOfCalculationTypesRef', планыобмена: 'ExchangePlanRef', бизнеспроцессы: 'BusinessProcessRef', задачи: 'TaskRef' };
export function dosParamTypes(params) {
  const out = new Map();
  for (const [key, v] of params || []) {
    if (!v) continue;
    if (v.k === 'str') out.set(key, { types: ['xs:string'], quals: v.v.length ? { str: { length: v.v.length, fixed: false } } : null });
    else if ((v.k === 'undef' || v.k === 'null') && !v.mock && !v.empty) out.set(key, v.k === 'undef' ? QR_UNDEF : QR_EMPTY);
    else if (v.k === 'num') out.set(key, { types: ['xs:decimal'], quals: null });
    else if (v.k === 'date') out.set(key, { types: ['xs:dateTime'], quals: null });
    else if (v.k === 'bool') out.set(key, { types: ['xs:boolean'], quals: null });
    else if (v.k === 'mdenum') {
      const m = /^([^.]+)\.([^.]+)\./.exec(String(v.text || ''));
      const one = m && QR_TABLES[m[1].toLowerCase()], kind = m && (DOS_PLURAL_REF[m[1].toLowerCase()] || (one && one[1]));
      if (kind) out.set(key, { types: ['cfg:' + kind + '.' + m[2]], quals: null });
    } else if (v.k === 'array' && (v.valueTable || v.part)) out.set(key, { types: [], quals: null, columns: [...(v.part && !v.set ? [{ name: 'НомерСтроки', types: ['xs:decimal'], quals: null }] : []), ...dosTableColumns(v).map((c) => ({ name: c.name, ...dosXmlTypes(c.td) }))] });
  }
  return out;
}

// A type description of the analysis back as the dump's spellings, for a table passed to a query.
const DOS_RU_XML = { СправочникСсылка: 'CatalogRef', ДокументСсылка: 'DocumentRef', ПеречислениеСсылка: 'EnumRef', ПланВидовХарактеристикСсылка: 'ChartOfCharacteristicTypesRef',
  ПланСчетовСсылка: 'ChartOfAccountsRef', ПланВидовРасчетаСсылка: 'ChartOfCalculationTypesRef', БизнесПроцессСсылка: 'BusinessProcessRef', ЗадачаСсылка: 'TaskRef', ПланОбменаСсылка: 'ExchangePlanRef' };
const DOS_RU_SIMPLE = { строка: 'xs:string', число: 'xs:decimal', булево: 'xs:boolean', дата: 'xs:dateTime', уникальныйидентификатор: 'v8:UUID', моментвремени: 'v8:PointInTime', виддвижениянакопления: 'v8:AccumulationRecordType', виддвижениябухгалтерии: 'v8:AccountingRecordType' };
export function dosXmlTypes(td) {
  if (!td) return { types: [], quals: null };
  const types = [];
  for (const t of td.types || []) {
    const m = /^([^.]+)\.(.+)$/.exec(t);
    const x = m ? (DOS_RU_XML[m[1]] ? 'cfg:' + DOS_RU_XML[m[1]] + '.' + m[2] : '') : DOS_RU_SIMPLE[String(t).toLowerCase()] || '';
    if (x) types.push(x);
  }
  const q = td.q || {};
  const quals = q.str || q.num || q.date ? { ...(q.str ? { str: q.str } : {}), ...(q.num ? { num: q.num } : {}), ...(q.date ? { date: q.date } : {}) } : null;
  return { types, quals };
}

// The columns of a value table of the analysis: [{ name, title, td }].
export function dosTableColumns(vt) {
  const out = [];
  for (const [key, type] of vt.columns || []) {
    if (key === '*') continue;
    const td = (vt.columnTypes && vt.columnTypes.get(key)) || (type ? { k: 'typedesc', types: [type], text: type } : null);
    out.push({ name: (vt.columnNames && vt.columnNames.get(key)) || key, title: (vt.columnTitles && vt.columnTitles.get(key)) || '', td });
  }
  return out;
}
