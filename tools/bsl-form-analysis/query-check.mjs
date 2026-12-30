// The text of a query the code writes as a literal, checked before the run: its syntax (the
// query builder's parser, web/query-builder-core.js), the tables of the configuration it
// reads and the fields of a table read by its alias. What the parser or the metadata here
// do not know is left unchecked: a temporary table, a virtual table of an accounting or
// calculation register, a field of a nested query, a path past the first field.
//
// meta: { core (BslQueryBuilderCore), list(dir) -> Map lower -> Name | null,
//   object(dir, name) -> { attributes, tabular } | null (objectMeta), register(dir, name) -> { dims, resources, attrs, periodic, turnovers, types? } | null }.

import { qsParse, sdblCore } from './bsl-query-schema.mjs';
import './bsl-query-schema-node.mjs';

// The tables of a query by the first part of their name: [Russian, English, dir, kind of getStandardAttributes].
const KINDS = [
  ['Справочник', 'Catalog', 'Catalogs', 'Catalog'],
  ['Документ', 'Document', 'Documents', 'Document'],
  ['РегистрСведений', 'InformationRegister', 'InformationRegisters', 'InformationRegister'],
  ['РегистрНакопления', 'AccumulationRegister', 'AccumulationRegisters', 'AccumulationRegister'],
  ['РегистрБухгалтерии', 'AccountingRegister', 'AccountingRegisters', 'AccountingRegister'],
  ['РегистрРасчета', 'CalculationRegister', 'CalculationRegisters', 'CalculationRegister'],
  ['ПланВидовХарактеристик', 'ChartOfCharacteristicTypes', 'ChartsOfCharacteristicTypes', 'ChartOfCharacteristicTypes'],
  ['ПланСчетов', 'ChartOfAccounts', 'ChartsOfAccounts', 'ChartOfAccounts'],
  ['ПланВидовРасчета', 'ChartOfCalculationTypes', 'ChartsOfCalculationTypes', 'ChartOfCalculationTypes'],
  ['Перечисление', 'Enum', 'Enums', 'Enum'],
  ['ПланОбмена', 'ExchangePlan', 'ExchangePlans', 'ExchangePlan'],
  ['БизнесПроцесс', 'BusinessProcess', 'BusinessProcesses', 'BusinessProcess'],
  ['Задача', 'Task', 'Tasks', 'Task'],
  ['ЖурналДокументов', 'DocumentJournal', 'DocumentJournals', ''],
  ['Константа', 'Constant', 'Constants', ''],
  ['Последовательность', 'Sequence', 'Sequences', ''],
  ['КритерийОтбора', 'FilterCriterion', 'FilterCriteria', ''],
];
const KIND = new Map();
for (const k of KINDS) { KIND.set(k[0].toLowerCase(), k); KIND.set(k[1].toLowerCase(), k); }

const OBJECT_DIRS = new Set(['Catalogs', 'Documents', 'ChartsOfCharacteristicTypes', 'ChartsOfAccounts', 'ChartsOfCalculationTypes', 'ExchangePlans', 'BusinessProcesses', 'Tasks']);
// Fields every object table has that the builder's standard lists leave out.
export const OBJECT_EXTRA = ['Ссылка', 'ПометкаУдаления', 'Предопределенный', 'ИмяПредопределенныхДанных', 'ВерсияДанных', 'Представление',
  'Код', 'Наименование', 'Родитель', 'Владелец', 'ЭтоГруппа', 'Номер', 'Дата', 'Проведен', 'МоментВремени', 'Стартован', 'Завершен',
  'ВедущаяЗадача', 'Выполнена', 'БизнесПроцесс', 'ТочкаМаршрута', 'ЭтотУзел', 'НомерОтправленного', 'НомерПринятого', 'Вид',
  'ЗапретитьИспользованиеВНовыхЗаписях', 'Порядок', 'ТипЗначения', 'ПериодДействияБазовый', 'ВидСубконто', 'Забалансовый',
  'ВидыСубконто', 'БазовыеВидыРасчета', 'ВедущиеВидыРасчета', 'ВытесняющиеВидыРасчета', 'ТочкиМаршрута'];
const REGISTER_EXTRA = ['Период', 'Регистратор', 'НомерСтроки', 'Активность', 'ВидДвижения', 'МоментВремени', 'Представление'];
// Tables every object has beside its tabular sections.
const OBJECT_TABLES = ['изменения', 'представления', 'видысубконто', 'базовыевидырасчета', 'ведущиевидырасчета', 'вытесняющиевидырасчета', 'состав', 'точкимаршрута', 'задачипоисполнителю'];
const PERIODS = ['Секунда', 'Минута', 'Час', 'День', 'Неделя', 'Декада', 'Месяц', 'Квартал', 'Полугодие', 'Год'];
const RESOURCE_SUFFIXES = ['', 'Остаток', 'НачальныйОстаток', 'КонечныйОстаток', 'Приход', 'Расход', 'Оборот'];
// The English names of the standard fields (SELECT T.Ref … FROM Catalog.X AS T), of the fields of
// virtual tables and of the virtual tables themselves.
const ENGLISH_FIELDS = ['Ref', 'DeletionMark', 'Predefined', 'PredefinedDataName', 'DataVersion', 'Presentation', 'Code', 'Description',
  'Parent', 'Owner', 'IsFolder', 'Number', 'Date', 'Posted', 'PointInTime', 'Started', 'Completed', 'HeadTask', 'Executed', 'BusinessProcess',
  'RoutePoint', 'ThisNode', 'SentNo', 'ReceivedNo', 'Order', 'ValueType', 'ActionPeriodIsBasic', 'ExtDimensionType', 'OffBalance', 'Kind',
  'ExtDimensionTypes', 'BaseCalculationTypes', 'LeadingCalculationTypes', 'DisplacingCalculationTypes', 'RoutePoints', 'LineNumber',
  'Period', 'Recorder', 'Active', 'RecordType', 'Type', 'Account', 'Value', 'Name'];
const ENGLISH_PERIODS = ['Second', 'Minute', 'Hour', 'Day', 'Week', 'TenDays', 'Month', 'Quarter', 'HalfYear', 'Year'];
const ENGLISH_SUFFIXES = ['Balance', 'OpeningBalance', 'ClosingBalance', 'Receipt', 'Expense', 'Turnover'];
const ENGLISH_VIRTUAL = { slicelast: 'СрезПоследних', slicefirst: 'СрезПервых', balance: 'Остатки', turnovers: 'Обороты', balanceandturnovers: 'ОстаткиИОбороты' };
export function queryStandardFieldNames(kind) {
  if (kind === 'DocumentJournal') return [...ENGLISH_FIELDS, 'Тип', 'МоментВремени', 'Ссылка', 'Представление'];
  return [...ENGLISH_FIELDS, ...(kind.endsWith('Register') ? REGISTER_EXTRA : OBJECT_EXTRA)];
}
const PERIOD_WORDS = new Set([...PERIODS, ...ENGLISH_PERIODS, 'ДеньГода', 'ДеньНедели', 'ДеньМесяца', 'DayOfYear', 'WeekDay'].map((x) => x.toLowerCase()));

// The functions of the query language (an aggregate is a node of its own), the types ВЫРАЗИТЬ names.
const FUNCTIONS = new Set(['ЗНАЧЕНИЕ', 'VALUE', 'ТИП', 'TYPE', 'ТИПЗНАЧЕНИЯ', 'VALUETYPE', 'ВЫРАЗИТЬ', 'CAST', 'ЕСТЬNULL', 'ISNULL',
  'ПРЕДСТАВЛЕНИЕ', 'PRESENTATION', 'ПРЕДСТАВЛЕНИЕССЫЛКИ', 'REFPRESENTATION', 'ПОДСТРОКА', 'SUBSTRING', 'ДАТАВРЕМЯ', 'DATETIME',
  'ГОД', 'YEAR', 'КВАРТАЛ', 'QUARTER', 'МЕСЯЦ', 'MONTH', 'ДЕНЬГОДА', 'DAYOFYEAR', 'ДЕНЬ', 'DAY', 'ДЕНЬМЕСЯЦА', 'НЕДЕЛЯ', 'WEEK',
  'ДЕНЬНЕДЕЛИ', 'WEEKDAY', 'ЧАС', 'HOUR', 'МИНУТА', 'MINUTE', 'СЕКУНДА', 'SECOND', 'НАЧАЛОПЕРИОДА', 'BEGINOFPERIOD', 'КОНЕЦПЕРИОДА',
  'ENDOFPERIOD', 'ДОБАВИТЬКДАТЕ', 'DATEADD', 'РАЗНОСТЬДАТ', 'DATEDIFF', 'СУММА', 'SUM', 'МАКСИМУМ', 'MAX', 'МИНИМУМ', 'MIN',
  'СРЕДНЕЕ', 'AVG', 'КОЛИЧЕСТВО', 'COUNT', 'АВТОНОМЕРЗАПИСИ', 'RECORDAUTONUMBER', 'УНИКАЛЬНЫЙИДЕНТИФИКАТОР', 'UUID',
  'РАЗМЕРХРАНИМЫХДАННЫХ', 'STOREDDATASIZE', 'СТРДЛИНА', 'ДЛИНАСТРОКИ', 'STRINGLENGTH', 'СОКРЛ', 'TRIML', 'СОКРП', 'TRIMR', 'СОКРЛП', 'TRIMALL',
  'ЛЕВ', 'LEFT', 'ПРАВ', 'RIGHT', 'СТРНАЙТИ', 'STRFIND', 'ВРЕГ', 'UPPER', 'НРЕГ', 'LOWER', 'СТРЗАМЕНИТЬ', 'STRREPLACE',
  'ACOS', 'ASIN', 'ATAN', 'COS', 'SIN', 'TAN', 'EXP', 'LOG', 'LOG10', 'POW', 'SQRT', 'ОКР', 'ROUND', 'ЦЕЛ', 'INT', 'АБС', 'ABS',
  'СТРОКА', 'STRING', 'ЧИСЛО', 'NUMBER', 'ДАТА', 'DATE', 'БУЛЕВО', 'BOOLEAN', 'ХЕШ', 'HASH']);

// The tables a reference type of an attribute reads (cfg:CatalogRef.X -> Справочник.X).
const REF_TABLE = { CatalogRef: 'Справочник', DocumentRef: 'Документ', ChartOfCharacteristicTypesRef: 'ПланВидовХарактеристик',
  ChartOfAccountsRef: 'ПланСчетов', ChartOfCalculationTypesRef: 'ПланВидовРасчета', ExchangePlanRef: 'ПланОбмена',
  BusinessProcessRef: 'БизнесПроцесс', TaskRef: 'Задача' };
const refTable = (type) => {
  const m = /^cfg:([A-Za-z]+)\.([^.]+)$/.exec(String(type));
  return m && REF_TABLE[m[1]] ? REF_TABLE[m[1]] + '.' + m[2] : null;
};
const VALUE_DIRS = new Set(['Enums', 'Catalogs', 'ChartsOfCharacteristicTypes', 'ChartsOfAccounts', 'ChartsOfCalculationTypes']);
const templated = (s) => /[#%{}&]/.test(String(s));

// A literal of the code, or a sum of literals: its text and the literal that starts it.
export function literalText(e) {
  if (!e) return null;
  if (e.t === 'lit' && e.v && e.v.k === 'str') return { text: String(e.v.v), lit: e };
  if (e.t === 'paren') return literalText(e.e);
  if (e.t === 'bin' && e.op === '+') {
    const l = literalText(e.l), r = literalText(e.r);
    return l && r ? { text: l.text + r.text, lit: l.lit } : null;
  }
  return null;
}

export const looksLikeQuery = (text) => /^\s*(ВЫБРАТЬ|SELECT|УНИЧТОЖИТЬ|DROP)\s/i.test(text);

// Problems of a query text: [{ message, line (1-based in the text), name, candidates () }], the
// parameters it names (lower -> name), and the syntax error { message, line, col } when it does not parse.
// opts.whole: the text is the query's whole text (not a piece the code assembles or changes) — its shape
// is checked: aliases, grouping, unions, the columns of its temporary tables.
// opts.closed: besides, the query has no temporary tables of another one (no МенеджерВременныхТаблиц) — a
// temporary table the batch does not put is missing.
// opts.fieldsOnly: only names that cannot be resolved against a known source, with unqualified names and lexical alias scopes.
export function checkQuery(text, meta, opts = {}) {
  // balancePeriods: lower parameter name -> the Остатки table whose Период it is (a date there excludes its moment).
  const out = { problems: [], params: new Map(), syntax: null, balancePeriods: new Map() };
  if (!sdblCore()) return out;
  const parsed = qsParse(text);
  if (parsed.error) {
    const m = /^(.*?)(?:,\s*строка (\d+), колонка (\d+))?$/s.exec(parsed.error);
    out.syntax = { message: m[1], line: m[2] ? +m[2] : 1, col: m[3] ? +m[3] : 1 };
    return out;
  }
  const lineOf = (needle) => {
    const at = text.toLowerCase().indexOf(needle.toLowerCase());
    return at < 0 ? 1 : text.slice(0, at).split('\n').length;
  };
  const none = () => [];
  const problem = (message, needle, name, candidates = none, kind) => {
    if (opts.fieldsOnly && kind !== 'missingField') return;
    out.problems.push({ message, line: lineOf(needle), name, candidates });
  };
  const tableCache = new Map();
  const table = (name) => {
    const key = name.toLowerCase();
    if (!tableCache.has(key)) tableCache.set(key, meta.resolveTable ? meta.resolveTable(name) : resolveTable(name, meta, out, lineOf));
    return tableCache.get(key);
  };
  const listed = (name) => {
    if (meta.resolveTable || !meta.list) return true;
    const [word, object] = name.split('.'), list = meta.list(KIND.get(word.toLowerCase())?.[2]);
    return !list || list.has(object.toLowerCase());
  };
  // The temporary tables the batch has put so far: lower name -> { fields } (null: columns unknown).
  const temps = new Map();
  const walk = (node, aliases) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const x of node) walk(x, aliases); return; }
    if (node.type === 'Select') { select(node, aliases); return; }
    if (node.type === 'Parameter' && node.name) out.params.set(String(node.name).toLowerCase(), node.name);
    if (node.type === 'FunctionCall') {
      const fn = String(node.name || '');
      // Names of values and types, not fields: ЗНАЧЕНИЕ(Справочник.Х.ПустаяСсылка), ТИП(Справочник.Х), ССЫЛКА Справочник.Х.
      if (/^(значение|value)$/i.test(fn)) { value(node.args && node.args[0]); return; }
      if (/^(тип|type)$/i.test(fn)) return;
      if (fn && !templated(fn) && !FUNCTIONS.has(fn.toUpperCase())) problem('Неизвестная функция "' + fn + '"', fn + '(', fn);
      // ВЫРАЗИТЬ(… КАК Строка(10)): the type is no expression.
      if (/^(выразить|cast)$/i.test(fn)) { walk(node.args && node.args[0], aliases); return; }
    }
    if (node.type === 'TableProjection') {
      walk(node.expression, aliases);
      const sections = opts.fieldsOnly && aliases && projectedMember(node.expression, aliases)?.tabular;
      const section = sections?.length === 1 && table(sections[0]);
      if (section?.fields) {
        const scope = new Map([['', section]]);
        scope.complete = scope.checkUndefined = true;
        scope.outer = aliases;
        walk(node.fields, scope);
      }
      return;
    }
    if (node.type === 'BinaryOp' && /^(REFS|ССЫЛКА)$/i.test(String(node.operator))) { walk(node.left, aliases); return; }
    if (node.type === 'CompoundIdentifier' && aliases && node.parts.length >= 2) field(node.parts, aliases);
    if (opts.fieldsOnly && node.type === 'Identifier' && aliases) unqualified(node.name, aliases);
    for (const [k, v] of Object.entries(node)) if (k !== 'source' && v && typeof v === 'object') walk(v, aliases);
  };
  // ЗНАЧЕНИЕ(Перечисление.X.Y), ЗНАЧЕНИЕ(Справочник.X.Предопределенный): the object and its value.
  const value = (arg) => {
    if (opts.fieldsOnly) return;
    if (!arg || arg.type !== 'CompoundIdentifier' || arg.parts.length !== 3 || templated(arg.parts.join('.'))) return;
    const kind = KIND.get(String(arg.parts[0]).toLowerCase());
    if (!kind || !VALUE_DIRS.has(kind[2])) return;
    const path = arg.parts.join('.');
    const list = meta.list(kind[2]);
    if (!list) return;
    const object = list.get(String(arg.parts[1]).toLowerCase());
    if (!object) { problem('Предопределенное значение не найдено (' + path + ')', path, arg.parts[1], () => [...list.values()]); return; }
    const v = String(arg.parts[2]).toLowerCase();
    if (v === 'пустаяссылка' || v === 'emptyref') return;
    const values = meta.values ? meta.values(kind[2], object) : null;
    if (values && !values.has(v)) problem('Предопределенное значение не найдено (' + path + ')', path, arg.parts[2], () => [...values.values()]);
  };
  const scopeOfAlias = (aliases, name) => {
    for (let scope = aliases; scope; scope = scope.outer) {
      if (scope.has(name)) return scope;
    }
    return undefined;
  };
  const sourceOfAlias = (aliases, name) => scopeOfAlias(aliases, name)?.get(name);
  // A field by an alias: its first name, and the names past it through reference attributes.
  const field = (parts, aliases, report = true) => {
    // A name the code puts in later (#Поле, %1).
    if (templated(parts.join('.'))) return;
    const p0 = String(parts[0]).toLowerCase();
    const aliasScope = opts.fieldsOnly ? scopeOfAlias(aliases, p0) : aliases;
    const a = aliasScope?.get(p0);
    if (!a && opts.fieldsOnly) return unqualified(parts[0], aliases, parts.slice(1), report);
    if (!a) { if (opts.whole) undefinedAlias(parts, aliases); return; }
    const f = String(parts[1]);
    if (opts.fieldsOnly) {
      for (let scope = aliases; scope; scope = scope.outer) {
        if ([...scope.values()].some(source => source.tabular?.has(p0))) {
          const path = parts.join('.');
          if (report) problem('Имя табличной части совпадает с псевдонимом в поле "' + path + '"', path, f, none, 'missingField');
          return;
        }
        if (scope === aliasScope) break;
      }
    }
    if (!a.fields || f === '*') return;
    if (!a.fields.has(f.toLowerCase())) {
      // A type, not a field: ССЫЛКА Документ.Заказ, ВЫРАЗИТЬ(… КАК Справочник.Товары) beside an alias Документ.
      const kind = KIND.get(p0);
      if (kind && parts.length === 2 && meta.list?.(kind[2])?.has(f.toLowerCase())) return;
      const path = parts[0] + '.' + f;
      if (report) problem('Поле не найдено "' + path + '"', path, f, () => [...a.fields.values()], 'missingField');
      return;
    }
    return follow(a, f, parts.slice(2), parts.slice(0, 2), report);
  };
  const memberInfo = (source, key) => ({ types: source.types?.get(key), tabular: source.tabular?.get(key) });
  const combineMembers = (members) => ({
    types: members.every((member) => member?.types) ? [...new Set(members.flatMap((member) => member.types))] : undefined,
    tabular: [...new Set(members.flatMap((member) => member?.tabular || []))],
  });
  const follow = (a, f, parts, prefix, report) => {
    if (report && !parts.length) return;
    let member = memberInfo(a, f.toLowerCase());
    for (let i = 0; i < parts.length; i++) {
      const n = String(parts[i]);
      const { types } = member;
      if (n === '*' || !types || (!opts.fieldsOnly && !types.length)) return;
      const key = n.toLowerCase();
      const targets = [...new Set(types)].map((type) => {
        const target = refTable(type);
        // A type of an object the configuration does not have is the attribute's error, not the query's.
        return target && listed(target) && table(target);
      });
      if (targets.some((target) => !target?.fields)) return;
      const matches = targets.filter((target) => target.fields.has(key));
      if (!matches.length) {
        const path = prefix.concat(parts.slice(0, i + 1)).join('.');
        if (report) problem('Поле не найдено "' + path + '"', path, n,
          () => [...new Set(targets.flatMap((target) => [...target.fields.values()]))], 'missingField');
        return;
      }
      if (report && i === parts.length - 1) return;
      member = combineMembers(matches.map((target) => memberInfo(target, key)));
    }
    return member;
  };
  const unqualified = (name, aliases, tail = [], report = true) => {
    if (!name || name === '*' || templated(name)) return;
    const key = String(name).toLowerCase();
    if (KIND.has(key) || PERIOD_WORDS.has(key)) return;
    for (let scope = aliases; scope; scope = scope.outer) {
      if (!scope.complete || !scope.checkUndefined || (report && scope.columns?.has(key))) return;
      const sources = [...scope.values()].filter((x) => x.fields?.has(key));
      if (sources.length) {
        return sources.length === 1 ? follow(sources[0], name, tail, [name], report) : undefined;
      }
    }
    if (report) problem('Поле не найдено "' + name + '"', name, name, none, 'missingField');
  };
  // X.Y where X is no alias of the query: reported only when every source of it (and of the queries
  // around it) has known fields and none is named X, and X is no column of the query (УПОРЯДОЧИТЬ ПО).
  const undefinedAlias = (parts, aliases) => {
    const p0 = String(parts[0]).toLowerCase();
    if (KIND.has(p0) || !aliases.checkUndefined) return;
    for (let s = aliases; s; s = s.outer) {
      if (!s.complete || s.has(p0) || (s.columns && s.columns.has(p0))) return;
      for (const x of s.values()) if (x.fields && x.fields.has(p0)) return;
    }
    problem('Не определен псевдоним "' + parts[0] + '"', parts[0] + '.' + parts[1], parts[0], () => [...aliases.keys()]);
  };
  // The columns of a query (its first statement): lower -> name; null when some has no name known here.
  const projectionName = ({ alias, expression: e }) => {
    if (alias) return alias;
    if (e?.type === 'CompoundIdentifier' && e.parts.length === 2 && e.parts[1] !== '*') return e.parts[1];
    if (e?.type === 'Identifier' && e.name !== '*') return e.name;
    return null;
  };
  const columns = (st) => {
    const cols = new Map();
    for (const f of st.fields || []) {
      const name = projectionName(f);
      if (!name || templated(name)) return null;
      cols.set(name.toLowerCase(), name);
    }
    return cols.size ? cols : null;
  };
  const projectedReference = (target, length) => {
    if (target?.type !== 'CompoundIdentifier' || target.parts.length !== length) return undefined;
    const objectKind = KIND.get(target.parts[0].toLowerCase())?.[3];
    const kind = objectKind && objectKind + 'Ref';
    if (REF_TABLE[kind]) return { types: ['cfg:' + kind + '.' + target.parts[1]] };
  };
  const projectedMember = (e, aliases) => {
    if (e?.type === 'Identifier') return unqualified(e.name, aliases, [], false);
    if (e?.type === 'CompoundIdentifier') return field(e.parts, aliases, false);
    if (e?.type === 'Literal' || e?.type === 'Parameter') return { types: [] };
    if (e?.type === 'TableProjection') return projectedMember(e.expression, aliases);
    if (e?.type === 'FunctionCall' && /^(выразить|cast)$/i.test(e.name)) {
      const target = e.args?.[1];
      const reference = projectedReference(target, 2);
      if (reference || !opts.fieldsOnly) return reference;
      if (/^(число|number|строка|string|булево|boolean|дата|date|datetime)$/i.test(target?.name || '')) return { types: [] };
    }
    if (!opts.fieldsOnly) return undefined;
    if (e?.type === 'CaseWhen') {
      const results = e.cases.map((branch) => projectedMember(branch.then, aliases));
      if (e.else) results.push(projectedMember(e.else, aliases));
      return combineMembers(results);
    }
    if (e?.type === 'Aggregate') {
      if (e.aggregateType === 'Min' || e.aggregateType === 'Max') return projectedMember(e.expression, aliases);
      if (['Count', 'Sum', 'Avg'].includes(e.aggregateType)) return { types: [] };
    }
    if (e?.type === 'FunctionCall') {
      if (/^(значение|value)$/i.test(e.name)) return projectedReference(e.args?.[0], 3);
      if (/^(естьnull|isnull)$/i.test(e.name) && e.args?.length === 2)
        return combineMembers(e.args.map((arg) => projectedMember(arg, aliases)));
    }
    return undefined;
  };
  const projectedName = (field, aliases) => {
    const e = field.expression;
    if (field.alias || e?.type !== 'CompoundIdentifier' || e.parts.includes('*')) return projectionName(field);
    const from = sourceOfAlias(aliases, e.parts[0].toLowerCase()) ? 1 : 0;
    return e.parts.slice(from).join('');
  };
  const projection = (st, aliases, intoTemporary, unionMember = false) => {
    const shape = [];
    const groups = (st.fields || []).map((f) => {
      const name = projectedName(f, aliases);
      const e = f.expression;
      let sources;
      if (e?.type === 'Identifier' && e.name === '*') sources = [...aliases.values()];
      if (e?.type === 'CompoundIdentifier' && e.parts.length === 2 && e.parts[1] === '*') {
        sources = [aliases.get(e.parts[0].toLowerCase())];
      }
      if (!sources) {
        // Later UNION branches contribute types by position, including unnamed expressions.
        if (name ? templated(name) : !unionMember && !(intoTemporary && e?.type === 'TableProjection')) return null;
        shape.push(null);
        return [{ name, ...projectedMember(e, aliases) }];
      }
      if (!sources.length || sources.some((source) => !source?.fields)) return null;
      shape.push(sources.map((source) => source.fields));
      // A dynamic list's temporary table exposes explicit columns and stars from derived sources.
      return sources.flatMap((source) => {
        if (intoTemporary && source.physical) {
          if (source.tabular?.size) {
            const path = e.parts?.join('.') || '*';
            problem('Табличная часть во временной таблице', path, path, none, 'missingField');
          }
          return [];
        }
        return [...source.fields].map(([key, name]) => ({ name, ...memberInfo(source, key) }));
      });
    });
    const members = groups.flat();
    if (intoTemporary) {
      for (const member of members) {
        if (member?.tabular?.length) {
          const name = member.name || 'INTO';
          problem('Табличная часть во временной таблице', name, name, none, 'missingField');
        }
      }
    }
    return groups.includes(null) ? null : { shape, members };
  };
  const projectedTable = (st, aliases, intoTemporary) => {
    const first = projection(st, aliases, intoTemporary);
    const branches = (aliases.unionBranches || []).map(({ statement, scope }) => projection(statement, scope, intoTemporary, true));
    if (!first) return { fields: null };
    // A star has a stable position only across projections of the same source schema.
    const sameShape = branches.every((branch) => branch && branch.members.length === first.members.length &&
      branch.shape.length === first.shape.length && first.shape.every((sources, i) => {
        const other = branch.shape[i];
        return sources ? other?.length === sources.length && sources.every((source, j) => source === other[j]) : other === null;
      }));
    const fields = new Map(), types = new Map(), tabular = new Map();
    first.members.forEach((member, index) => {
      if (!member.name) return;
      const key = member.name.toLowerCase();
      const merged = sameShape ? combineMembers([member, ...branches.map((branch) => branch.members[index])]) : member;
      fields.set(key, member.name);
      if ((!branches.length || sameShape) && merged.types) types.set(key, merged.types);
      if (merged.tabular?.length) tabular.set(key, merged.tabular);
    });
    return { fields, types, tabular };
  };
  // A condition of a virtual table (СрезПоследних(, Условие)): the names it reads are the register's.
  const condition = (node, fields, tableName) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const x of node) condition(x, fields, tableName); return; }
    if (node.type === 'Select') { walk(node, null); return; }
    if (node.type === 'Parameter' && node.name) out.params.set(String(node.name).toLowerCase(), node.name);
    if (node.type === 'FunctionCall' && /^(значение|value|тип|type)$/i.test(String(node.name))) { if (/^(значение|value)$/i.test(String(node.name))) value(node.args && node.args[0]); return; }
    let name = null;
    if (node.type === 'Identifier') name = node.name;
    else if (node.type === 'CompoundIdentifier') name = node.parts[0];
    if (name != null) {
      const l = String(name).toLowerCase();
      if (!templated(name) && name !== '*' && !PERIOD_WORDS.has(l) && !KIND.has(l) && !fields.has(l))
        problem('Поле не найдено "' + name + '" в условии виртуальной таблицы ' + tableName, String(name), String(name), () => [...fields.values()]);
      return;
    }
    for (const v of Object.values(node)) if (v && typeof v === 'object') condition(v, fields, tableName);
  };
  const select = (st, outer, member = false, unionColumns = undefined) => {
    const hasSources = (st.from || []).length > 0;
    const aliases = new Map();
    // A SELECT without FROM cannot read fields of its enclosing query.
    aliases.outer = opts.fieldsOnly && !hasSources ? null : outer || null;
    aliases.complete = true;
    const source = (s) => {
      if (!s || !s.source) return;
      const src = s.source;
      let alias = s.alias;
      let description, physical = false;
      if (src.type === 'Table' && src.name) {
        const name = String(src.name);
        const parts = name.split('.');
        if (parts.length === 1 && !templated(name)) {
          const l = name.toLowerCase();
          if (temps.has(l)) description = opts.whole ? temps.get(l) : null;
          else if (opts.closed && l !== 'константы' && l !== 'constants') problem('Таблица не найдена "' + name + '"', name, name);
        } else {
          physical = true;
          const t = table(name);
          description = t;
          const period = src.params && src.params[0];
          if (parts.length === 3 && /^(регистрнакопления|accumulationregister|регистрбухгалтерии|accountingregister)$/i.test(parts[0]) && /^(остатки|balance)$/i.test(parts[2])
            && period && period.type === 'Parameter' && period.name) out.balancePeriods.set(String(period.name).toLowerCase(), name);
          if (t && t.condition && src.params && opts.whole) {
            condition(src.params[t.condition.index], t.condition.fields, name);
            walk(src.params.filter((_, i) => i !== t.condition.index), null);
          } else walk(src.params, null);
        }
        if (!alias) alias = parts.pop();
      } else if (src.type === 'Subquery') {
        if (src.query?.type === 'Select') {
          const selected = select(src.query, aliases);
          description = opts.fieldsOnly ? projectedTable(src.query, selected, false) : { fields: columns(src.query) };
        } else walk(src.query, aliases);
      }
      if (!description?.fields) aliases.complete = false;
      if (alias) aliases.set(String(alias).toLowerCase(), { ...description, physical });
      if (opts.fieldsOnly && s.on) walk(s.on, aliases);
      for (const j of s.joins || []) source(j);
    };
    // Undefined aliases only in a statement with sources.
    aliases.checkUndefined = hasSources || opts.fieldsOnly;
    for (const s of st.from || []) source(s);
    aliases.columns = new Map();
    for (const f of st.fields || []) {
      if (f.alias) aliases.columns.set(String(f.alias).toLowerCase(), f.alias);
      const e = f.expression;
      if (e && e.type === 'CompoundIdentifier') aliases.columns.set(String(e.parts[e.parts.length - 1]).toLowerCase(), 1);
    }
    for (const [k, v] of Object.entries(st)) {
      if (k === 'from') {
        if (!opts.fieldsOnly) for (const s of v || []) for (const j of [s, ...(s.joins || [])]) walk(j.on, aliases);
        continue;
      }
      if (k === 'unions') {
        const names = opts.fieldsOnly && (unionColumns !== undefined ? unionColumns : columns(st));
        if (opts.fieldsOnly) aliases.unionBranches = [];
        for (const { statement } of v || []) {
          const scope = select(statement, opts.fieldsOnly ? outer : aliases, true, names);
          if (opts.fieldsOnly) aliases.unionBranches.push({ statement, scope });
        }
        continue;
      }
      if (k === 'orderBy' && opts.fieldsOnly && unionColumns !== undefined) {
        // The parser attaches sorting to the last UNION branch. Its names come from the first branch.
        const projected = aliases.columns, complete = aliases.complete;
        aliases.columns = unionColumns;
        aliases.complete = !!unionColumns && complete;
        walk(v, aliases);
        aliases.columns = projected;
        aliases.complete = complete;
        continue;
      }
      if (k === 'fields' && opts.fieldsOnly) {
        const projected = aliases.columns;
        aliases.columns = null;
        walk(v, aliases);
        aliases.columns = projected;
        continue;
      }
      // ИТОГИ ПО names the columns of the query.
      if (k === 'totals') { const save = aliases.checkUndefined; aliases.checkUndefined = false; walk(v, aliases); aliases.checkUndefined = save; continue; }
      if (v && typeof v === 'object') walk(v, aliases);
    }
    if (opts.whole && !opts.fieldsOnly) statement(st, aliases, member);
    return aliases;
  };
  // The rules of one statement: its aliases, its grouping, the columns of its union.
  const statement = (st, aliases, member) => {
    const fields = st.fields || [];
    const star = (q) => (q.fields || []).some((f) => f.expression && ((f.expression.type === 'Identifier' && f.expression.name === '*') || (f.expression.type === 'CompoundIdentifier' && f.expression.parts.includes('*'))));
    if (!member) {
      const seen = new Set();
      for (const f of fields) {
        if (!f.alias || templated(f.alias)) continue;
        const l = String(f.alias).toLowerCase();
        if (seen.has(l)) problem('Повторяющийся псевдоним поля "' + f.alias + '"', ' ' + f.alias, f.alias);
        seen.add(l);
      }
      const unions = st.unions || [];
      if (unions.length && !star(st)) {
        for (const u of unions) {
          const q = u.statement;
          if (!q || star(q) || (q.fields || []).length === fields.length) continue;
          const word = /ОБЪЕДИНИТЬ|UNION/i.exec(text);
          problem('Разное количество полей в объединяемых запросах', word ? word[0] : '', 'ОБЪЕДИНИТЬ');
          break;
        }
      }
    }
    // СГРУППИРОВАТЬ ПО: a field of a table outside the aggregates is one of the grouping (or a field
    // through one of them); a table grouped by its reference is left alone.
    const group = st.groupBy || [];
    if (group.length) {
      const keys = [];
      const plain = new Set();
      const collect = (n) => {
        if (!n || typeof n !== 'object') return;
        if (Array.isArray(n)) { n.forEach(collect); return; }
        if (n.type === 'CompoundIdentifier') { keys.push(n.parts.map((x) => String(x).toLowerCase())); return; }
        if (n.type === 'Identifier') { plain.add(String(n.name).toLowerCase()); return; }
        for (const v of Object.values(n)) if (v && typeof v === 'object') collect(v);
      };
      collect(group);
      if (keys.some((k) => templated(k.join('.'))) || [...plain].some(templated)) return;
      // СГРУППИРОВАТЬ ПО Измерение.Поле: a field named without an alias — left alone.
      if (keys.some((k) => !aliases.has(k[0]))) return;
      for (const f of fields) {
        const e = f.expression;
        if (!e || e.type !== 'CompoundIdentifier' || e.parts.length < 2 || e.parts.includes('*') || templated(e.parts.join('.'))) continue;
        const parts = e.parts.map((x) => String(x).toLowerCase());
        if (!aliases.has(parts[0]) || plain.has(parts[1])) continue;
        const ok = keys.some((k) => {
          if (k[0] !== parts[0]) return false;
          if (k.length === 2 && /^(ссылка|ref)$/.test(k[1])) return true;
          const n = Math.min(k.length, parts.length);
          return k.slice(0, n).join('.') === parts.slice(0, n).join('.');
        });
        if (!ok) problem('Поле "' + e.parts.join('.') + '" не входит в группировку', e.parts.join('.'), e.parts[e.parts.length - 1]);
      }
    }
  };
  for (const q of parsed.model.queries || []) {
    if (q.type === 'Select') {
      const aliases = select(q, null);
      if (q.into && !templated(q.into)) {
        const description = opts.fieldsOnly ? projectedTable(q, aliases, true) : { fields: columns(q) };
        temps.set(String(q.into).toLowerCase(), description);
      }
    } else if (q.type === 'DropTable' && q.tableName && !templated(q.tableName)) {
      const l = String(q.tableName).toLowerCase();
      if (!temps.has(l) && opts.closed) problem('Таблица не найдена "' + q.tableName + '"', q.tableName, q.tableName);
      temps.delete(l);
    } else walk(q, null);
  }
  return out;
}

// A table of the configuration by its name in a query: { fields: Map lower -> name, types: Map lower ->
// [types of an attribute], condition: { index, fields } of a virtual table's Условие } or { fields: null }
// (unknown fields); null for a name the check does not resolve (a temporary table). A missing one adds a problem.
function resolveTable(name, meta, out, lineOf) {
  const parts = String(name).split('.');
  // A temporary table, or a name the code puts in later (Документ.%1).
  if (parts.length < 2 || /[%#&]/.test(name)) return null;
  const kind = KIND.get(parts[0].toLowerCase());
  if (!kind) return null;
  const [, , dir, std] = kind;
  const list = meta.list(dir);
  if (!list) return { fields: null };
  if (!list.has(parts[1].toLowerCase())) {
    out.problems.push({ message: 'Таблица не найдена "' + name + '"', line: lineOf(name), name: parts[1], candidates: () => [...list.values()] });
    return { fields: null };
  }
  const objName = list.get(parts[1].toLowerCase());
  const fields = new Map();
  const types = new Map();
  const add = (n) => { if (n) fields.set(String(n).toLowerCase(), n); };
  const typed = (a) => { add(a.name); if (a.types && a.types.length) types.set(String(a.name).toLowerCase(), a.types); };
  const done = (extra) => { for (const n of ENGLISH_FIELDS) add(n); return { fields, types, ...extra }; };
  // A table of the English names (Changes, SliceLast) the check does not know.
  const english = /^[A-Za-z_\d]+$/.test(parts[2] || '');
  const standard = (k) => { if (k && meta.core) for (const f of meta.core.getStandardAttributes(k, {})) add(f.name); };
  if (OBJECT_DIRS.has(dir) || dir === 'Enums') {
    const o = dir === 'Enums' ? null : meta.object(dir, objName);
    if (dir !== 'Enums' && !o) return { fields: null };
    if (parts.length === 2) {
      standard(std);
      for (const n of OBJECT_EXTRA) add(n);
      if (o) { for (const a of o.attributes) typed(a); for (const t of o.tabular) add(t.name); }
      for (const n of meta.extra ? meta.extra(dir, objName) : []) add(n);
      return done();
    }
    if (parts.length > 3) return { fields: null };
    const ts = o && o.tabular.find((t) => t.name.toLowerCase() === parts[2].toLowerCase());
    if (!ts) {
      if (english || OBJECT_TABLES.includes(parts[2].toLowerCase())) return { fields: null };
      out.problems.push({ message: 'Таблица не найдена "' + name + '"', line: lineOf(name), name: parts[2], candidates: () => (o ? o.tabular.map((t) => t.name) : []) });
      return { fields: null };
    }
    standard('TabularSection');
    for (const a of ts.attributes) typed(a);
    add('Представление');
    return done();
  }
  if (dir === 'InformationRegisters' || dir === 'AccumulationRegisters') {
    const r = meta.register(dir, objName);
    if (!r) return { fields: null };
    const own = [...r.dims, ...r.resources, ...r.attrs];
    // The types of the fields named as the register's own: Рег.Контрагент.ИНН is followed through the reference.
    const typedOwn = (names) => { for (const n of names) { const t = r.types && r.types.get(String(n).toLowerCase()); if (t && t.length) types.set(String(n).toLowerCase(), t); } };
    if (parts.length === 2) {
      typedOwn(own);
      standard(std);
      for (const n of [...REGISTER_EXTRA, ...own]) add(n);
      for (const n of meta.extra ? meta.extra(dir, objName) : []) add(n);
      return done();
    }
    if (parts.length > 3) return { fields: null };
    // The fields an Условие of a virtual table may read: the register's all.
    const whole = new Map();
    for (const n of [...REGISTER_EXTRA, ...own, ...ENGLISH_FIELDS, ...(meta.extra ? meta.extra(dir, objName) : [])]) whole.set(String(n).toLowerCase(), n);
    if (meta.core) for (const f of meta.core.getStandardAttributes(std, {})) whole.set(String(f.name).toLowerCase(), f.name);
    const virtuals = meta.core ? meta.core.getVirtualTables(std, objName, r.dims.map((n) => ({ name: n })), r.resources.map((n) => ({ name: n })), r.attrs.map((n) => ({ name: n })), { isPeriodic: r.periodic, registerTypeKind: r.turnovers ? 'Turnovers' : 'Balance' }) : [];
    const label = (ENGLISH_VIRTUAL[parts[2].toLowerCase()] || parts[2]).toLowerCase();
    const vt = virtuals.find((v) => String(v.label).toLowerCase() === label);
    if (!vt) {
      if (english || parts[2].toLowerCase() === 'изменения') return { fields: null };
      out.problems.push({ message: 'Таблица не найдена "' + name + '"', line: lineOf(name), name: parts[2], candidates: () => virtuals.map((v) => v.label) });
      return { fields: null };
    }
    // The fields of a virtual table: its own list and what the builder adds (detailedChildren), widened.
    for (const f of vt.children || []) add(f.name);
    for (const n of [...REGISTER_EXTRA, ...r.dims, ...r.attrs]) add(n);
    typedOwn([...r.dims, ...r.attrs]);
    for (const n of meta.extra ? meta.extra(dir, objName) : []) add(n);
    for (const p of PERIODS) add('Период' + p);
    for (const res of r.resources) for (const s of RESOURCE_SUFFIXES) add(res + s);
    for (const p of ENGLISH_PERIODS) add(p + 'Period');
    for (const res of r.resources) for (const s of ENGLISH_SUFFIXES) add(res + s);
    const index = (vt.params || []).findIndex((x) => x.name === 'Условие');
    return done(index >= 0 ? { condition: { index, fields: whole } } : {});
  }
  if (parts.length > 2 && dir !== 'AccountingRegisters' && dir !== 'CalculationRegisters') return { fields: null };
  return { fields: null };
}

// The fields of a table the object's attributes leave out: accounting flags of a chart of accounts,
// addressing attributes of a task, every common attribute (a separator of data areas too).
export function extraFields(texts, commons) {
  const out = [...commons];
  for (const text of texts) {
    if (!text) continue;
    for (const m of text.matchAll(/<(AccountingFlag|ExtDimensionAccountingFlag|AddressingAttribute|Dimension|Resource) uuid="[^"]*">\s*(?:<InternalInfo>[\s\S]*?<\/InternalInfo>\s*)?<Properties>\s*(?:<ObjectBelonging>[^<]*<\/ObjectBelonging>\s*)?<Name>([^<]+)<\/Name>/g)) out.push(m[2]);
  }
  return out;
}

// The dimensions, resources and attributes of a register from its descriptors (the configuration's, the extensions').
// typesOf(member's XML) -> its types, defined types replaced: r.types, lower name -> [type]; absent — no types.
export function registerFields(texts, typesOf = null) {
  const r = { dims: [], resources: [], attrs: [], periodic: false, turnovers: false, types: new Map() };
  let any = false;
  for (const text of texts) {
    if (!text) continue;
    any = true;
    for (const m of text.matchAll(/<(Dimension|Resource|Attribute) uuid="[^"]*">\s*(?:<InternalInfo>[\s\S]*?<\/InternalInfo>\s*)?<Properties>\s*(?:<ObjectBelonging>[^<]*<\/ObjectBelonging>\s*)?<Name>([^<]+)<\/Name>/g)) {
      const list = m[1] === 'Dimension' ? r.dims : m[1] === 'Resource' ? r.resources : r.attrs;
      if (!list.includes(m[2])) list.push(m[2]);
      if (!typesOf) continue;
      // An extension may widen the type of a borrowed field: the types of every description together.
      const key = m[2].toLowerCase(), end = text.indexOf('</' + m[1] + '>', m.index);
      const own = typesOf(text.slice(m.index, end < 0 ? text.length : end));
      r.types.set(key, [...new Set([...(r.types.get(key) || []), ...own])]);
    }
    const p = /<InformationRegisterPeriodicity>([^<]*)</.exec(text);
    if (p && !/^Nonperiodical$/i.test(p[1].trim())) r.periodic = true;
    if (/<RegisterType>Turnovers</.test(text)) r.turnovers = true;
  }
  return any ? r : null;
}
