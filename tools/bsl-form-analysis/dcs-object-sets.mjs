// The value tables a report hands its data composition schema as external
// data sets (data sets of the "object" kind): the module's call of
// ПроцессорКомпоновкиДанных.Инициализировать(Макет, ВнешниеНаборыДанных, ...),
// the structure it passes computed by the analysis, the columns of each table
// with their types. A table filled from a query is typed by the query's
// columns (query-result-types.mjs); columns added in code by their type
// descriptions.
//
//   objectSetColumns(index, { rel, owner }) ->
//     { sets: { name: { columns: [{ name, title, type, types }], partial } }, method, line, notes }
//     | { error }
//   type: the column's type as the schema editor types it (СправочникСсылка.X, Строка(50), Число(15, 2));
//   types: the analysis' type names; partial: the table has columns whose names the analysis does not know.
import { evaluateAt, moduleOf } from './query-from-code.mjs';
import { exprText } from './bsl-parser.mjs';
import { queryResultColumns, queryTypeMeta, typeDescriptionOf } from './query-result-types.mjs';
import { parseErrorText } from './static-check.mjs';

const DOS_EVENT = /^(прикомпоновкерезультата|oncomposeresult)$/;
const DOS_INIT = /^(инициализировать|initialize)$/;

function dosWalk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const n of node) dosWalk(n, visit); return; }
  if (node.t) visit(node);
  for (const k in node) if (k !== 'parent' && node[k] && typeof node[k] === 'object') dosWalk(node[k], visit);
}

// The columns of the query results the interpreter meets, typed by the metadata (Запрос.Выполнить()
// of a text it assembles): the budget that makes Выполнить give them.
export function queryColumnsBudget(index) {
  const meta = queryTypeMeta(index);
  return (text, params) => {
    const cols = queryResultColumns(text, meta, dosParamTypes(params));
    return cols && cols.map((c) => ({ name: c.name, td: typeDescriptionOf(c) }));
  };
}

// The calls Инициализировать(Макет, Наборы, ...) of a module: the event's first.
export function initializeSites(parsed) {
  const sites = [];
  for (const method of parsed.methods.values()) {
    dosWalk(method.body, (n) => {
      if (n.t === 'call' && n.callee && n.callee.t === 'member' && DOS_INIT.test(n.callee.lname) && n.args && n.args.length >= 2 && n.args[1])
        sites.push({ method: method.name, event: DOS_EVENT.test(method.lname), line: n.args[1].line || n.line, expression: exprText(parsed, n.args[1]) });
    });
  }
  return sites.sort((a, b) => (b.event - a.event) || (a.line - b.line));
}

// The types of the query's parameters as the code set them: { types, quals } or a table's { columns }.
const DOS_PLURAL_REF = { справочники: 'CatalogRef', документы: 'DocumentRef', перечисления: 'EnumRef', планывидовхарактеристик: 'ChartOfCharacteristicTypesRef',
  планысчетов: 'ChartOfAccountsRef', планывидоврасчета: 'ChartOfCalculationTypesRef', планыобмена: 'ExchangePlanRef', бизнеспроцессы: 'BusinessProcessRef', задачи: 'TaskRef' };
function dosParamTypes(params) {
  const out = new Map();
  for (const [key, v] of params || []) {
    if (!v) continue;
    if (v.k === 'str') out.set(key, { types: ['xs:string'], quals: null });
    else if (v.k === 'num') out.set(key, { types: ['xs:decimal'], quals: null });
    else if (v.k === 'date') out.set(key, { types: ['xs:dateTime'], quals: null });
    else if (v.k === 'bool') out.set(key, { types: ['xs:boolean'], quals: null });
    else if (v.k === 'mdenum') {
      const m = /^([^.]+)\.([^.]+)\./.exec(String(v.text || ''));
      const kind = m && DOS_PLURAL_REF[m[1].toLowerCase()];
      if (kind) out.set(key, { types: ['cfg:' + kind + '.' + m[2]], quals: null });
    } else if (v.k === 'array' && v.valueTable) out.set(key, { types: [], quals: null, columns: dosTableColumns(v).map((c) => ({ name: c.name, ...dosXmlTypes(c.td) })) });
  }
  return out;
}

// A type description of the analysis back as the dump's spellings, for a table passed to a query.
const DOS_RU_XML = { СправочникСсылка: 'CatalogRef', ДокументСсылка: 'DocumentRef', ПеречислениеСсылка: 'EnumRef', ПланВидовХарактеристикСсылка: 'ChartOfCharacteristicTypesRef',
  ПланСчетовСсылка: 'ChartOfAccountsRef', ПланВидовРасчетаСсылка: 'ChartOfCalculationTypesRef', БизнесПроцессСсылка: 'BusinessProcessRef', ЗадачаСсылка: 'TaskRef', ПланОбменаСсылка: 'ExchangePlanRef' };
const DOS_RU_SIMPLE = { строка: 'xs:string', число: 'xs:decimal', булево: 'xs:boolean', дата: 'xs:dateTime', уникальныйидентификатор: 'v8:UUID' };
function dosXmlTypes(td) {
  if (!td) return { types: [], quals: null };
  const types = [];
  for (const t of td.types || []) {
    const m = /^(\w+)\.(.+)$/.exec(t);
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

// A type as the schema editor types it; '' for one it does not take (noted).
const DOS_EDITOR_REF = /^(Справочник|Документ|Перечисление|ПланВидовХарактеристик|ПланСчетов|ПланВидовРасчета|БизнесПроцесс|Задача|ПланОбмена)Ссылка\.[\p{L}_][\p{L}\d_]*$/u;
export function editorType(td, skipped = []) {
  if (!td) return '';
  const q = td.q || {};
  const out = [];
  for (const t of td.types || []) {
    const l = String(t).toLowerCase();
    if (l === 'строка' || l === 'string') out.push(q.str && q.str.length ? 'Строка(' + q.str.length + (q.str.fixed ? ', фикс.' : '') + ')' : 'Строка');
    else if (l === 'число' || l === 'number') out.push(q.num && q.num.digits ? 'Число(' + q.num.digits + ', ' + (q.num.frac || 0) + (q.num.nonNegative ? '; неотрицательное' : '') + ')' : 'Число');
    else if (l === 'дата' || l === 'date') out.push(q.date === 'Date' ? 'Дата(дата)' : q.date === 'Time' ? 'Дата(время)' : 'Дата(дата и время)');
    else if (l === 'булево' || l === 'boolean') out.push('Булево');
    else if (l === 'уникальныйидентификатор' || l === 'uuid') out.push('УникальныйИдентификатор');
    else if (DOS_EDITOR_REF.test(t)) out.push(t);
    else if (!skipped.includes(t)) skipped.push(t);
  }
  return [...new Set(out)].join(', ');
}

export function objectSetColumns(index, { rel, owner = '' }) {
  const mod = moduleOf(index, rel);
  const parsed = mod && (owner ? mod.exts.find((x) => x.owner === owner) : mod.base);
  if (!parsed || !parsed.methods) return { error: 'Модуль объекта не найден: ' + rel };
  const sites = initializeSites(parsed);
  /* Bodies are parsed as they are walked: a call the parser lost is not a call the module lacks. */
  const broken = !sites.length && (parsed.errors || [])[0] && parseErrorText(parsed.errors[0]);
  if (broken) return { error: 'Модуль объекта не разобран: строка ' + broken.line + ' — ' + broken.message };
  if (!sites.length) return { error: 'В модуле объекта нет вызова ПроцессорКомпоновкиДанных.Инициализировать(Макет, ВнешниеНаборыДанных) — наборы-объекты нечем заполнить' };
  const queryColumns = queryColumnsBudget(index);
  const notes = [];
  const run = (site, conditions) => {
    const out = {};
    const r = evaluateAt(index, { rel, owner, line: site.line, expression: site.expression, mocks: { conditions, values: {} }, engine: 'interpreter', budget: { queryColumns, strict: false, computing: false }, _out: out });
    return { r, value: out.value };
  };
  for (const site of sites) {
    let first;
    try { first = run(site, {}); } catch (e) {
      notes.push(site.method + ', строка ' + site.line + ': ' + (e.message || e));
      continue;
    }
    // The tables of the sets, by the set's name in lower case: { name, columns (name lower -> column) }.
    const tables = new Map();
    const unknownSets = new Map();
    const take = ({ r, value }) => {
      if (!r || !r.found || !value || value.k !== 'struct') return false;
      for (const f of value.map.values()) {
        const t = f.value;
        const key = String(f.name).toLowerCase();
        if (!t || t.k !== 'array' || !t.valueTable) {
          if (t && t.k !== 'undef' && !tables.has(key)) unknownSets.set(key, f.name + '»: ' + (t.k === 'unknown' ? 'таблица не вычислена' + (t.text ? ' (' + t.text + ')' : '') : 'не таблица значений'));
          continue;
        }
        unknownSets.delete(key);
        const table = tables.get(key) || { name: f.name, columns: new Map(), partial: false };
        for (const c of dosTableColumns(t)) {
          const l = c.name.toLowerCase();
          const had = table.columns.get(l);
          table.columns.set(l, had ? { ...had, td: dosUnionTd(had.td, c.td), title: had.title || c.title } : c);
        }
        if (t.columns.has('*')) table.partial = true;
        tables.set(key, table);
      }
      return true;
    };
    const known = take(first);
    // A value that depends on conditions of the code: its columns are those of
    // the branches — every condition asked taken true, then false.
    const asked = first.r ? [...new Set([...(first.r.conditions || []), ...(first.r.otherConditions || [])])].slice(0, 40) : [];
    if ((!known || unknownSets.size) && asked.length) {
      for (const answer of [true, false]) {
        try { take(run(site, Object.fromEntries(asked.map((c) => [c, answer])))); } catch { /* the other answer may still do */ }
      }
    }
    if (!tables.size && !unknownSets.size) {
      notes.push(site.method + ', строка ' + site.line + ': значение «' + site.expression + '» не вычислено' + (first.r && first.r.shown ? ' (' + first.r.shown + ')' : ''));
      continue;
    }
    for (const why of unknownSets.values()) notes.push('набор «' + why);
    const sets = {};
    const skipped = [];
    for (const t of tables.values()) {
      sets[t.name] = {
        columns: [...t.columns.values()].map((c) => ({ name: c.name, title: c.title, type: editorType(c.td, skipped), types: c.td ? c.td.types : [] })),
        partial: t.partial,
      };
    }
    if (skipped.length) notes.push('типы без поддержки в схеме пропущены: ' + skipped.join(', '));
    return { sets, method: site.method, line: site.line, notes };
  }
  return { error: notes.join('; ') || 'Внешние наборы данных не вычислены' };
}

// Two type descriptions of a column as one: the types of both.
function dosUnionTd(a, b) {
  if (!a) return b;
  if (!b) return a;
  const types = [...new Set([...(a.types || []), ...(b.types || [])])];
  return { ...a, types, text: types.join(', '), q: { ...(b.q || {}), ...(a.q || {}) } };
}
