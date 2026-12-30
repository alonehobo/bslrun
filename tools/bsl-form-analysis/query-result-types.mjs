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
import { sdblCore } from './bsl-query-schema.mjs';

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
const QR_BOOL = { types: ['xs:boolean'], quals: null };
const QR_DATE = { types: ['xs:dateTime'], quals: null };
const QR_NONE = { types: [], quals: null };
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
  const registers = new Map();
  return index.queryTypeMeta ||= {
    core: sdblCore(),
    object: (dir, name) => index.objectMeta(dir, name),
    register: (dir, name) => {
      const key = dir + '/' + String(name).toLowerCase();
      if (!registers.has(key)) registers.set(key, parseRegisterMeta(read(dir + '/' + name + '.xml'), dir, read));
      return registers.get(key);
    },
  };
}

// The union of value types: every type of each; qualifiers of the widest.
export function unionTypes(list) {
  const types = [];
  let quals = null;
  for (const t of list) {
    if (!t) continue;
    for (const x of t.types) if (!types.includes(x)) types.push(x);
    if (!t.quals) continue;
    quals = quals ? { ...quals } : {};
    const q = t.quals;
    if (q.str) quals.str = !quals.str ? q.str : { length: quals.str.length === 0 || q.str.length === 0 ? 0 : Math.max(quals.str.length, q.str.length), fixed: false };
    if (q.num) quals.num = !quals.num ? q.num : { digits: Math.max(quals.num.digits, q.num.digits), frac: Math.max(quals.num.frac, q.num.frac), nonNegative: quals.num.nonNegative && q.num.nonNegative };
    if (q.date) quals.date = !quals.date || quals.date === q.date ? q.date : 'DateTime';
  }
  return { types, quals };
}

const qrTyped = (a) => a ? { types: a.types || [], quals: a.quals || null } : QR_NONE;
const qrLower = (s) => String(s || '').toLowerCase();

export function queryResultColumns(text, meta, params = new Map()) {
  const core = meta && meta.core;
  if (!core || !core.parseSdbl) return null;
  let pkg;
  try { pkg = core.parseSdbl(String(text || '')); } catch { return null; }
  const temps = new Map();
  let last = null;
  for (const q of (pkg && pkg.queries) || []) {
    if (!q || q.type !== 'Select') continue;
    const cols = qrSelectColumns(q, meta, params, temps);
    if (q.into) temps.set(qrLower(q.into), cols);
    else last = cols;
  }
  return last;
}

// The columns of a statement: the names of its first query, the types of all.
function qrSelectColumns(q, meta, params, temps) {
  const own = qrStatementColumns(q, meta, params, temps);
  for (const u of q.unions || []) {
    const other = u.query ? qrStatementColumns(u.query, meta, params, temps) : [];
    own.forEach((c, i) => { if (other[i]) Object.assign(c, unionTypes([c, other[i]]), { name: c.name }); });
  }
  return own;
}

function qrStatementColumns(q, meta, params, temps) {
  const scope = new QueryScope(meta, params, temps);
  for (const c of q.from || []) scope.addFrom(c);
  const taken = new Set();
  let generated = 0;
  return (q.fields || []).map((f) => {
    let name = f.alias || scope.autoName(f.expression);
    if (!name) name = 'Поле' + (++generated);
    let n = 0;
    const base = name;
    while (taken.has(qrLower(name))) name = base + (++n);
    taken.add(qrLower(name));
    const t = typeof f.expression === 'string' ? QR_NONE : scope.type(f.expression);
    return { name, types: t.types, quals: t.quals };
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

  // A table of the configuration: an object, its tabular section, a register and its virtual tables.
  table(name) {
    const parts = name.split('.');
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
      return parts.join('');
    }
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
    return out.length ? unionTypes(out) : QR_NONE;
  }

  type(e) {
    if (!e || typeof e === 'string') return QR_NONE;
    switch (e.type) {
      case 'Literal':
        return e.valueType === 'string' ? { types: ['xs:string'], quals: { str: { length: String(e.value || '').length, fixed: false } } }
          : e.valueType === 'number' ? QR_NUM : e.valueType === 'boolean' ? QR_BOOL : e.valueType === 'date' ? QR_DATE : QR_NONE;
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
        const t = p && QR_TABLES[qrLower(p[0])];
        return t && t[1] ? qrRef(t[1], p[1]) : QR_NONE;
      }
      case 'ВЫРАЗИТЬ': case 'CAST': return qrCastType(args[1]);
      case 'ЕСТЬNULL': case 'ISNULL': return unionTypes(args.map((a) => this.type(a)));
      case 'МАКСИМУМ': case 'MAX': case 'МИНИМУМ': case 'MIN': return this.type(args[0]);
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
      case 'УНИКАЛЬНЫЙИДЕНТИФИКАТОР': case 'UUID': return { types: ['v8:UUID'], quals: null };
      default: return QR_NONE;
    }
  }
}

function qrTypedOf(list, n) {
  const a = (list || []).find((x) => qrLower(x.name) === n);
  return a ? qrTyped(a) : null;
}

function qrColumnSource(cols) {
  return { field: (n) => { const c = (cols || []).find((x) => qrLower(x.name) === n); return c ? { types: c.types, quals: c.quals } : null; } };
}

// A field of an object's table: an attribute (standard ones among them), a tabular section, Представление.
function qrObjectField(m, dir, self, n) {
  const a = qrTypedOf(m.attributes, n);
  if (a) return a;
  if (n === 'ссылка' || n === 'ref') return self;
  if (n === 'представление' || n === 'presentation' || n === 'имяпредопределенныхданных' || n === 'predefineddataname') return QR_STR;
  if (n === 'предопределенный' || n === 'predefined' || n === 'пометкаудаления' || n === 'deletionmark') return QR_BOOL;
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
  if (n === 'номерстроки' || n === 'linenumber') return QR_NUM;
  if (n === 'активность' || n === 'active') return QR_BOOL;
  if (n === 'виддвижения' || n === 'recordtype') return { types: [r.kind === 'AccountingRegisters' ? 'v8:AccountingRecordType' : 'v8:AccumulationRecordType'], quals: null };
  // The recorder: a document the analysis does not look up.
  if (n === 'регистратор' || n === 'recorder') return QR_NONE;
  return null;
}

// The type ВЫРАЗИТЬ names: Строка(10), Число(15, 2), Дата, Булево, Справочник.Имя.
function qrCastType(t) {
  if (!t) return QR_NONE;
  const name = t.type === 'FunctionCall' ? String(t.name) : t.type === 'Identifier' ? t.name : t.type === 'CompoundIdentifier' ? t.parts.join('.') : '';
  const nums = t.type === 'FunctionCall' ? (t.args || []).map((a) => (a && a.type === 'Literal' ? Number(a.value) : 0)) : [];
  const l = qrLower(name);
  if (l === 'строка' || l === 'string') return { types: ['xs:string'], quals: { str: { length: nums[0] || 0, fixed: false } } };
  if (l === 'число' || l === 'number') return { types: ['xs:decimal'], quals: nums.length ? { num: { digits: nums[0] || 0, frac: nums[1] || 0, nonNegative: false } } : null };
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
const QR_XML_SIMPLE_RU = { 'xs:string': 'Строка', 'xs:decimal': 'Число', 'xs:boolean': 'Булево', 'xs:dateTime': 'Дата', 'v8:UUID': 'УникальныйИдентификатор',
  'v8:AccumulationRecordType': 'ВидДвиженияНакопления', 'v8:AccountingRecordType': 'ВидДвиженияБухгалтерии' };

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
