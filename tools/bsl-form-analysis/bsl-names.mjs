// The English names of the platform in the code and in queries: each has a Russian one, which the interpreter computes by.
// The properties, the methods and the values of enumerations are those of the syntax helper (the platform catalog);
// here are only the names it has none for: the standard attributes and the tables and fields of queries.
import { canonType, platformEntry } from './bsl-arg-types.mjs';

const enPairs = (text) => new Map(text.trim().split(/\s+/).map((x) => x.split('=')).map(([en, ru]) => [en.toLowerCase(), ru]));
// The standard attributes of objects and of records of registers.
const EN_STANDARD = enPairs(`Ref=Ссылка DeletionMark=ПометкаУдаления Predefined=Предопределенный PredefinedDataName=ИмяПредопределенныхДанных
DataVersion=ВерсияДанных Code=Код Description=Наименование Parent=Родитель Owner=Владелец IsFolder=ЭтоГруппа Number=Номер Date=Дата
Posted=Проведен Started=Стартован Completed=Завершен HeadTask=ВедущаяЗадача Executed=Выполнена BusinessProcess=БизнесПроцесс
RoutePoint=ТочкаМаршрута ThisNode=ЭтотУзел SentNo=НомерОтправленного ReceivedNo=НомерПринятого Order=Порядок ValueType=ТипЗначения
ActionPeriodIsBasic=ПериодДействияБазовый ExtDimensionType=ВидСубконто TurnoversOnly=ТолькоОбороты OffBalance=Забалансовый Kind=Вид
ExtDimensionTypes=ВидыСубконто BaseCalculationTypes=БазовыеВидыРасчета LeadingCalculationTypes=ВедущиеВидыРасчета
DisplacingCalculationTypes=ВытесняющиеВидыРасчета LineNumber=НомерСтроки Period=Период Recorder=Регистратор Active=Активность
RecordType=ВидДвижения Account=Счет AccountDr=СчетДт AccountCr=СчетКт CalculationType=ВидРасчета ActionPeriod=ПериодДействия
RegistrationPeriod=ПериодРегистрации BegOfActionPeriod=ПериодДействияНачало EndOfActionPeriod=ПериодДействияКонец
BegOfBasePeriod=БазовыйПериодНачало EndOfBasePeriod=БазовыйПериодКонец ReversingEntry=Сторно`);
// The fields of queries beside them.
const EN_QUERY_FIELDS = enPairs(`Presentation=Представление PointInTime=МоментВремени Type=Тип Value=Значение RoutePoints=ТочкиМаршрута Node=Узел MessageNo=НомерСообщения
SecondPeriod=ПериодСекунда MinutePeriod=ПериодМинута HourPeriod=ПериодЧас DayPeriod=ПериодДень WeekPeriod=ПериодНеделя TenDaysPeriod=ПериодДекада
MonthPeriod=ПериодМесяц QuarterPeriod=ПериодКвартал HalfYearPeriod=ПериодПолугодие YearPeriod=ПериодГод`);
// The tables: the kind, the table of it.
const EN_TABLES = enPairs(`Catalog=Справочник Document=Документ InformationRegister=РегистрСведений AccumulationRegister=РегистрНакопления
AccountingRegister=РегистрБухгалтерии CalculationRegister=РегистрРасчета ChartOfCharacteristicTypes=ПланВидовХарактеристик
ChartOfAccounts=ПланСчетов ChartOfCalculationTypes=ПланВидовРасчета Enum=Перечисление ExchangePlan=ПланОбмена BusinessProcess=БизнесПроцесс
Task=Задача DocumentJournal=ЖурналДокументов Constant=Константа Sequence=Последовательность FilterCriterion=КритерийОтбора`);
const EN_VIRTUAL = enPairs(`SliceLast=СрезПоследних SliceFirst=СрезПервых Balance=Остатки Turnovers=Обороты BalanceAndTurnovers=ОстаткиИОбороты
DrCrTurnovers=ОборотыДтКт RecordsWithExtDimensions=ДвиженияССубконто ExtDimensions=Субконто Changes=Изменения Boundaries=Границы
TasksByExecutive=ЗадачиПоИсполнителю ActualActionPeriod=ФактическийПериодДействия ScheduleData=ДанныеГрафика`);
const EN_PERIODICITY = enPairs(`Second=Секунда Minute=Минута Hour=Час Day=День Week=Неделя TenDays=Декада Month=Месяц Quarter=Квартал HalfYear=Полугодие
Year=Год Period=Период Record=Запись Recorder=Регистратор Auto=Авто RegisterRecords=Движения RegisterRecordsAndPeriodBoundaries=ДвиженияИГраницыПериода`);
const EN_NUMBERED = [[/^extdimension(type)?(dr|cr)?(\d+)$/, (m) => (m[1] ? 'ВидСубконто' : 'Субконто') + enSide(m[2]) + m[3]], [/^balanced(ext)?dimension(\d+)$/, (m) => 'КорСубконто' + m[2]], [/^balancedaccount$/, () => 'КорСчет']];
const enSide = (x) => (!x ? '' : x.toLowerCase() === 'dr' ? 'Дт' : 'Кт');
// The field of a resource in a virtual table: AmountOpeningBalanceDr is AmountНачальныйОстатокДт.
const EN_RESOURCE = /^(.+?)(Opening|Closing)?(Splitted)?(Balance|Receipt|Expense|Turnover)(Dr|Cr)?$/i;
const EN_FORMS = { balance: 'Остаток', receipt: 'Приход', expense: 'Расход', turnover: 'Оборот' };

export const isEnglish = (l) => { const c = l.charCodeAt(0); return c > 64 && c < 123; };

/** The Russian name of a standard attribute by its English one, lower case; '' when it is none. */
export function russianAttribute(l) {
  const ru = EN_STANDARD.get(l);
  if (ru) return ru;
  for (const [re, name] of EN_NUMBERED) { const m = re.exec(l); if (m) return name(m); }
  return '';
}

/** The name of a column by the path of its field: Ref.Description is «СсылкаНаименование» (1C 8.3.27). */
export const columnPath = (parts) => parts.map((p, i) => { const l = String(p).toLowerCase(); return (i && isEnglish(l) && (russianAttribute(l) || EN_QUERY_FIELDS.get(l))) || p; }).join('');
/** ПРЕДСТАВЛЕНИЕ(Т.Ссылка) without КАК is «СсылкаПредставление»; of no field — undefined. */
export const presentedPath = (e) => (e && e.type === 'FunctionCall' && /^(ПРЕДСТАВЛЕНИЕ|PRESENTATION|ПРЕДСТАВЛЕНИЕССЫЛКИ|REFPRESENTATION)$/i.test(e.name) && e.args && e.args[0] && /^(Compound)?Identifier$/.test(e.args[0].type) ? e.args[0] : undefined);

/** The Russian name of a property or of a method (kind: 'properties', 'methods') of a type of the platform; '' when unknown. */
export function russianMember(type, l, kind) {
  const entry = type && platformEntry(type), x = entry && entry[kind].get(l);
  return (x && x[0]) || '';
}

/** The same of a type not known: the name every type of the platform that has it gives; '' when they differ. */
let enCommon = null;
export function russianMemberOfAny(l, kind) {
  const catalog = globalThis.BslPlatformCatalog;
  if (!enCommon || enCommon.of !== catalog) {
    enCommon = { of: catalog, methods: new Map(), properties: new Map() };
    for (const t of Object.values((catalog && catalog.t) || {})) for (const [names, list] of [[enCommon.methods, t.m], [enCommon.properties, t.en ? null : t.p]]) for (const [ru, en] of Object.values(list || {})) {
      const key = String(en || '').toLowerCase(), was = names.get(key);
      if (key) names.set(key, was === undefined || was.toLowerCase() === ru.toLowerCase() ? ru : '');
    }
  }
  return enCommon[kind].get(l) || '';
}

let enGlobals = null;
/** The Russian name of a function (kind 'm') or of a property (kind 'p') of the global context; '' when unknown. */
export function russianGlobal(l, kind = 'm') {
  const catalog = globalThis.BslPlatformCatalog;
  if (!enGlobals || enGlobals.of !== catalog) {
    const names = (list) => new Map(Object.values(list || {}).filter((x) => x[1]).map((x) => [x[1].toLowerCase(), x[0]]));
    enGlobals = { of: catalog, m: names(catalog && catalog.g.m), p: names(catalog && catalog.g.p) };
  }
  return enGlobals[kind].get(l) || '';
}

/** «Тип.Значение» of an enumeration of the platform (or of a library of pictures, colours) by any of its names. */
export function russianEnum(owner, name) {
  const plain = owner + '.' + name;
  if (!isEnglish(owner) && !isEnglish(name)) return plain;
  const type = owner.toLowerCase() === 'key' ? 'Клавиша' : canonType(owner), entry = platformEntry(type.toLowerCase());
  const x = entry && entry.properties.get(name.toLowerCase());
  return x && !/\.\.\./.test(x[0]) ? type + '.' + x[0] : entry ? type + '.' + name : plain;
}

// ---------- queries ----------
const EN_WORDS = new RegExp('(?<![\\p{L}\\d_&])(?:' + [...EN_STANDARD.keys(), ...EN_QUERY_FIELDS.keys(), ...EN_TABLES.keys(), 'extdimension\\w*', 'balanced\\w+', '\\w+\\.\\w+'].join('|') + ')(?![\\p{L}\\d_])', 'iu');

/** The name of a table of a query in Russian: Catalog.X — Справочник.X, AccumulationRegister.X.Balance — РегистрНакопления.X.Остатки. */
export function queryTableName(name) {
  const parts = String(name).split('.'), kind = EN_TABLES.get(parts[0].toLowerCase());
  if (parts.length < 2) return parts[0].toLowerCase() === 'constants' ? 'Константы' : name;
  const of = kind || parts[0], register = /^(Регистр|Последовательность|ПланОбмена|Задача|Справочник|Документ|План|Бизнес|Константа)/i.test(of);
  const last = parts.length === 3 && register && EN_VIRTUAL.get(parts[2].toLowerCase());
  // A tabular section may have such a name of its own: only what an object has beside its sections is renamed.
  const own = last && (/^Регистр|^Последовательность/i.test(of) || /^(Изменения|ЗадачиПоИсполнителю)$/.test(last));
  return [of, ...parts.slice(1, 2), ...(parts.length === 3 ? [own ? last : enSection(of, parts[2])] : parts.slice(2))].join('.');
}
const enSection = (kind, name) => (/^План(Счетов|ВидовРасчета)$/i.test(kind) && /^(ВидыСубконто|(Базовые|Ведущие|Вытесняющие)ВидыРасчета)$/.test(EN_STANDARD.get(name.toLowerCase()) || '') ? EN_STANDARD.get(name.toLowerCase()) : name);

/** A tree of a query (parseSdbl) with the English names of the platform replaced by the Russian ones. has(table, name) says whether
 *  the table of the configuration has a field of that very name: it stays. temp(name) — the columns of a temporary table made before.
 *  A column without КАК is called by the Russian name whatever the text says: T.Ref is «Ссылка» (1C 8.3.27). */
export function russianQuery(ast, text, has, temp = () => null) {
  if (!EN_WORDS.test(text)) return ast;
  const made = new Map(), madeOf = (name) => made.get(name.toLowerCase()) || { names: new Set((temp(name) || []).map((c) => c.toLowerCase())) };
  const fieldOf = (source, name) => {
    const l = String(name).toLowerCase(), { table, columns } = source;
    if (!/[a-z\d]$/.test(l) || (table && has(table, l))) return name;
    const ru = russianAttribute(l) || EN_QUERY_FIELDS.get(l);
    // A nested query, a temporary table: by the columns they have.
    if (!table) return ru && columns && !columns.names.has(l) && (columns.star || columns.names.has(ru.toLowerCase())) ? ru : name;
    if (ru) return ru;
    const m = /^Регистр[^.]*\.[^.]+\.(Остатки|Обороты|ОстаткиИОбороты|ОборотыДтКт)$/i.test(table) && EN_RESOURCE.exec(name);
    return m ? m[1] + (!m[2] ? '' : m[2].toLowerCase() === 'opening' ? 'Начальный' : 'Конечный') + (m[3] ? 'Развернутый' : '') + EN_FORMS[m[4].toLowerCase()] + enSide(m[5]) : name;
  };
  // scope: { sources: [{ alias, table }], outer, outputs } — table is '' for a nested query and a temporary table.
  const sourceOf = (scope, alias) => { for (let s = scope; s; s = s.outer) { const x = s.sources.find((y) => y.alias === alias); if (x) return x; } return null; };
  const pathOf = (parts, scope) => {
    const s = parts.length > 1 && sourceOf(scope, parts[0].toLowerCase());
    if (s) return [parts[0], fieldOf(s, parts[1]), ...parts.slice(2)];
    // The full name of a table in place of its alias: Catalog.Goods.Ref.
    const full = parts.length > 2 && scope && scope.sources.find((x) => x.full && x.full.length < parts.length && x.full.every((p, i) => p === parts[i].toLowerCase()));
    if (full) { const n = full.full.length; return [...full.table.split('.'), fieldOf(full, parts[n]), ...parts.slice(n + 1)]; }
    return [bareOf(parts[0], scope), ...parts.slice(1)];
  };
  const bareOf = (name, scope) => {
    for (let s = scope; s; s = s.outer) {
      if (s.outputs && s.outputs.has(String(name).toLowerCase())) return name;
      for (const x of s.sources) { const ru = fieldOf(x, name); if (ru !== name) return ru; }
    }
    return name;
  };
  const value = (parts) => (parts.length === 2 && !EN_TABLES.has(parts[0].toLowerCase()) ? russianEnum(parts[0], parts[1]).split('.') : queryTableName(parts.slice(0, 2).join('.')).split('.').concat(parts.slice(2).map((p) => (/^emptyref$/i.test(p) ? 'ПустаяСсылка' : p))));
  const walk = (e, scope) => {
    if (!e || typeof e !== 'object') return e;
    if (Array.isArray(e)) return e.map((x) => walk(x, scope));
    switch (e.type) {
      case 'Select': return select(e, scope);
      case 'CompoundIdentifier': return { ...e, parts: pathOf(e.parts, scope) };
      case 'Identifier': return { ...e, name: bareOf(e.name, scope) };
      case 'FunctionCall':
        if (/^(ЗНАЧЕНИЕ|VALUE|ТИП|TYPE)$/i.test(e.name)) return { ...e, args: (e.args || []).map((a) => (a && a.type === 'CompoundIdentifier' ? { ...a, parts: value(a.parts) } : a)) };
        break;
      case 'BinaryOp':
        if (e.operator === 'REFS') return { ...e, left: walk(e.left, scope), right: e.right && e.right.parts ? { ...e.right, parts: value(e.right.parts) } : e.right };
        break;
      // Т.Товары.(НомерСтроки, …): the fields are those of the section.
      case 'TableProjection': {
        const of = walk(e.expression, scope), s = of.parts && sourceOf(scope, of.parts[0].toLowerCase()), table = s && s.table ? s.table + '.' + of.parts[of.parts.length - 1] : '';
        return { ...e, expression: of, fields: (e.fields || []).map((f) => output(f, { sources: [{ alias: '', table, columns: null }], outer: scope })) };
      }
      default:
    }
    const out = {};
    for (const [k, v] of Object.entries(e)) out[k] = v && typeof v === 'object' ? walk(v, scope) : v;
    return out;
  };
  const output = (f, scope) => ({ ...f, expression: walk(f.expression, scope) });
  // The columns a query gives: { names, star }.
  const columnsOf = (q) => {
    const names = new Set(), out = { names, star: false };
    for (const f of (q && q.fields) || []) {
      const e = f.expression, parts = e && (e.parts || (e.type === 'Identifier' ? [e.name] : null));
      if (f.alias) names.add(String(f.alias).toLowerCase()); else if (parts && parts.at(-1) === '*') out.star = true; else if (parts) names.add(parts.slice(parts.length > 1 ? 1 : 0).join('').toLowerCase());
    }
    return out;
  };
  const source = (c, scope, inner) => {
    const s = c.source, out = { ...c };
    if (s && s.type === 'Table') {
      const name = queryTableName(s.name), base = name.split('.').slice(0, 2).join('.');
      out.source = { ...s, name, ...(s.params ? { params: s.params.map((p, i) => (p && p.type === 'Identifier' && i < 3 && EN_PERIODICITY.has(p.name.toLowerCase()) && !/Срез/.test(name) ? { ...p, name: EN_PERIODICITY.get(p.name.toLowerCase()) } : walk(p, { sources: [{ alias: '', table: base }], outer: null }))) } : {}) };
    } else out.source = s && s.type === 'JoinedTable' ? { ...s, clauses: s.clauses.map((x) => source(x, scope, inner)) } : walk(s, scope);
    if (c.joins) out.joins = c.joins.map((j) => source(j, scope, inner));
    if (c.on) out.on = walk(c.on, inner);
    return out;
  };
  const sourcesOf = (clauses, outer) => (clauses || []).flatMap((c) => {
    const s = c.source, own = s && s.type === 'JoinedTable' ? sourcesOf(s.clauses, outer) : [], name = s && s.type === 'Table' ? String(s.name) : '', parts = name.split('.');
    if (!s || s.type !== 'JoinedTable') own.push({ alias: String(c.alias || (parts.length > 2 ? parts[1] + parts[2] : parts[parts.length - 1])).toLowerCase(), table: parts.length > 1 || /^constants$/i.test(name) ? queryTableName(name) : '', columns: parts.length > 1 ? null : name ? madeOf(name) : nested(s, outer), full: !c.alias && parts.length > 1 ? parts.map((p) => p.toLowerCase()) : null });
    return [...own, ...sourcesOf(c.joins, outer)];
  });
  const nested = (s, outer) => { const q = s && (s.type === 'Select' ? s : s.query || s.statement || s.subquery); return q && q.type === 'Select' ? columnsOf(select(q, outer)) : null; };
  const select = (q, outer) => {
    const scope = { sources: sourcesOf(q.from, outer), outer }, out = { ...q };
    out.fields = (q.fields || []).map((f) => output(f, scope));
    const named = new Set((q.fields || []).map((f) => f.alias).filter(Boolean).map((x) => String(x).toLowerCase()));
    if (q.from) out.from = q.from.map((c) => source(c, outer, scope));
    // УПОРЯДОЧИТЬ ПО, ИМЕЮЩИЕ and ИТОГИ name the columns of the result first.
    const shown = { ...scope, outputs: named };
    for (const [k, v] of Object.entries(q)) {
      if (k === 'type' || k === 'fields' || k === 'from' || !v || typeof v !== 'object') continue;
      out[k] = k === 'unions' ? v.map((u) => ({ ...u, statement: select(u.statement, outer) })) : k === 'indexBy' || k === 'indexSets' ? v : walk(v, k === 'where' || k === 'groupBy' ? scope : shown);
    }
    if (q.into) made.set(String(q.into).toLowerCase(), columnsOf(out));
    return out;
  };
  return { ...ast, queries: (ast.queries || []).map((q) => (q && q.type === 'Select' ? select(q, null) : q)) };
}
