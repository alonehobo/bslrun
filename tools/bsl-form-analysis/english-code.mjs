// Test aid: code in Russian written over in English — the keywords, the names of the platform (by the syntax helper), the
// queries in its strings. What 1C recorded for the Russian code must come of the English one too.
// A name that is ambiguous, or that stands in a string of the same code (a key, a column), stays Russian.
const KEYWORDS = new Map(Object.entries({ если: 'If', тогда: 'Then', иначеесли: 'ElsIf', иначе: 'Else', конецесли: 'EndIf', для: 'For', каждого: 'Each', из: 'In', по: 'To', цикл: 'Do', конеццикла: 'EndDo', пока: 'While',
  процедура: 'Procedure', конецпроцедуры: 'EndProcedure', функция: 'Function', конецфункции: 'EndFunction', перем: 'Var', знач: 'Val', экспорт: 'Export', возврат: 'Return', прервать: 'Break', продолжить: 'Continue',
  попытка: 'Try', исключение: 'Except', конецпопытки: 'EndTry', вызватьисключение: 'Raise', новый: 'New', и: 'And', или: 'Or', не: 'Not', истина: 'True', ложь: 'False', неопределено: 'Undefined', null: 'Null',
  перейти: 'Goto', выполнить: 'Execute', асинх: 'Async', ждать: 'Await', добавитьобработчик: 'AddHandler', удалитьобработчик: 'RemoveHandler' }));
const QUERY = new Map(Object.entries({ выбрать: 'SELECT', различные: 'DISTINCT', первые: 'TOP', разрешенные: 'ALLOWED', из: 'FROM', как: 'AS', где: 'WHERE', сгруппировать: 'GROUP', упорядочить: 'ORDER', по: 'BY', итоги: 'TOTALS',
  общие: 'OVERALL', иерархия: 'HIERARCHY', возр: 'ASC', убыв: 'DESC', и: 'AND', или: 'OR', не: 'NOT', в: 'IN', между: 'BETWEEN', подобно: 'LIKE', есть: 'IS', null: 'NULL', сумма: 'SUM', количество: 'COUNT', максимум: 'MAX',
  минимум: 'MIN', среднее: 'AVG', выбор: 'CASE', когда: 'WHEN', тогда: 'THEN', иначе: 'ELSE', конец: 'END', внутреннее: 'INNER', левое: 'LEFT', правое: 'RIGHT', полное: 'FULL', внешнее: 'OUTER', соединение: 'JOIN', объединить: 'UNION',
  все: 'ALL', поместить: 'INTO', уничтожить: 'DROP', имеющие: 'HAVING', ссылка: 'REFS', значение: 'VALUE', выразить: 'CAST', естьnull: 'ISNULL', истина: 'TRUE', ложь: 'FALSE', автоупорядочивание: 'AUTOORDER' }));
const TABLES = { справочник: 'Catalog', документ: 'Document', регистрсведений: 'InformationRegister', регистрнакопления: 'AccumulationRegister', регистрбухгалтерии: 'AccountingRegister', перечисление: 'Enum',
  планвидовхарактеристик: 'ChartOfCharacteristicTypes', плансчетов: 'ChartOfAccounts', планвидоврасчета: 'ChartOfCalculationTypes' };
const FIELDS = { ссылка: 'Ref', наименование: 'Description', код: 'Code', родитель: 'Parent', владелец: 'Owner', этогруппа: 'IsFolder', пометкаудаления: 'DeletionMark', дата: 'Date', номер: 'Number', проведен: 'Posted',
  период: 'Period', регистратор: 'Recorder', активность: 'Active', виддвижения: 'RecordType', номерстроки: 'LineNumber', представление: 'Presentation', моментвремени: 'PointInTime' };
const VIRTUAL = { срезпоследних: 'SliceLast', срезпервых: 'SliceFirst', остатки: 'Balance', обороты: 'Turnovers', остаткииобороты: 'BalanceAndTurnovers' };

let names = null;
function platform() {
  if (names) return names;
  const c = globalThis.BslPlatformCatalog, members = new Map(), types = new Map(), globals = { m: new Map(), p: new Map() };
  const put = (map, ru, en) => { if (en) map.set(ru, map.has(ru) && map.get(ru).toLowerCase() !== en.toLowerCase() ? '' : en); };
  for (const [key, t] of Object.entries(c.t)) { if (t.e && !/[\s.<]/.test(t.e)) types.set(key, t.e); for (const list of [t.m, t.p]) for (const [ru, x] of Object.entries(list)) if (/^[\w]+$/.test(x[1] || '')) put(members, ru, x[1]); }
  for (const k of ['m', 'p']) for (const [ru, x] of Object.entries(c.g[k])) if (x[1]) globals[k].set(ru, x[1]);
  return (names = { members, types, globals });
}

const WORD = /^[\p{L}_][\p{L}\p{M}\d_]*$/u;
const TOKENS = /"(?:[^"]|"")*"|\/\/[^\n]*|'[^']*'|&[\p{L}]+|[\p{L}_][\p{L}\p{M}\d_]*|\s+|[^]/gu;

/** A query (as a string of the code holds it, its quotes doubled) in English. */
export function englishQuery(text) {
  const t = text.match(/""[^"]*""|\/\/[^\n]*|&[\p{L}\d_]+|[\p{L}_][\p{L}\d_]*|[^]/gu) || [];
  let prev = '', named = false;
  return t.map((x, i) => {
    const l = x.toLowerCase(), before = prev;
    if (/\S/.test(x)) prev = l;
    if (!WORD.test(x)) return x;
    if (before === 'как') return x;
    const next = t.slice(i + 1).find((y) => /\S/.test(y));
    if (before === '.') return FIELDS[l] || (next === '(' || VIRTUAL[l] ? VIRTUAL[l] : '') || x;
    if (next === '.' && TABLES[l]) return TABLES[l];
    return QUERY.get(l) && next !== '.' && !(l === 'ссылка' && !TABLES[String(next).toLowerCase()]) && !(l === 'значение' && next !== '(') && !(l === 'количество' && next !== '(') && !(l === 'сумма' && next !== '(') ? QUERY.get(l) : x;
  }).join('');
}

/** The code in English. queries: those of its strings too. */
export function englishCode(text, { queries = false } = {}) {
  const { members, types, globals } = platform(), tokens = text.match(TOKENS) || [];
  const said = new Set(tokens.filter((x) => x[0] === '"').flatMap((x) => (x.match(/[\p{L}_][\p{L}\d_]*/gu) || []).map((w) => w.toLowerCase())));
  // Names the code makes itself: variables, parameters, methods.
  const own = new Set(), skip = (i, d) => { let j = i + d; while (tokens[j] && /^(\s+|\/\/.*)$/.test(tokens[j])) j += d; return j; };
  tokens.forEach((x, i) => { if (!WORD.test(x)) return; const p = (tokens[skip(i, -1)] || '').toLowerCase(), n = tokens[skip(i, 1)]; if ((n === '=' && p !== '.') || ['каждого', 'перем', 'знач', 'процедура', 'функция', 'для'].includes(p)) own.add(x.toLowerCase()); });
  return tokens.map((x, i) => {
    if (x[0] === '"') return queries && /^"\s*(ВЫБРАТЬ|ПОМЕСТИТЬ)\s/i.test(x) ? '"' + englishQuery(x.slice(1, -1)) + '"' : x;
    if (!WORD.test(x)) return x;
    const l = x.toLowerCase(), p = (tokens[skip(i, -1)] || '').toLowerCase(), n = tokens[skip(i, 1)];
    if (p === '.') {
      const owner = (tokens[skip(skip(i, -1), -1)] || '').toLowerCase(), t = globalThis.BslPlatformCatalog.t[owner];
      if (t && !own.has(owner) && t.p[l]) return /^\w+$/.test(t.p[l][1]) ? t.p[l][1] : x;
      return (!said.has(l) && members.get(l)) || x;
    }
    if (own.has(l)) return x;
    if (p === 'новый') return types.get(l) || x;
    if (KEYWORDS.has(l) && !(l === 'выполнить' && n !== '(')) return KEYWORDS.get(l);
    if (n === '(') return globals.m.get(l) || x;
    return globals.p.get(l) || (n === '.' && globalThis.BslPlatformCatalog.t[l]?.en ? types.get(l) : '') || x;
  }).join('');
}
