// A data composition schema (Template.xml with DataCompositionSchema) checked before a run:
//   - the query of each data set (query-check.mjs): syntax, tables, fields by alias;
//   - the expressions of parameters, calculated fields, resources and data set links (DcsExpr.check,
//     dcs-expr.js): syntax, functions, the fields and parameters of the schema;
//   - data set links name data sets of the schema, data sets name its data sources;
//   - the parameters a query names are declared in the schema;
//   - the fields the settings variants name (selection, filter, order, grouping) are fields of the
//     schema, when each of its data sets lists all of its fields (no set the code fills, no query
//     whose columns are unknown here, no characteristics).
//
// checkDcs(text, meta) -> [{ message, line, kind ('runtime'), name, candidates }]
// meta: query-check's metadata; DcsExpr is read from globalThis (null — expressions unchecked).

import { checkQuery } from './query-check.mjs';
import { qsParse } from './bsl-query-schema.mjs';

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
export const unescape = (s) => String(s).replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENTITIES[e.toLowerCase()]));
const tagText = (block, tag) => { const m = new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>').exec(block); return m ? unescape(m[1]).trim() : null; };

// The data sets of a schema as the code reads them (СхемаКомпоновкиДанных.НаборыДанных):
// [{ type ('DataSetQuery', 'DataSetObject', 'DataSetUnion'), name, query (null — not a query), dataSource }].
export function dcsDataSets(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/<dataSet\s[^>]*xsi:type="([^"]+)"[^>]*>/g)) {
    const own = text.slice(m.index, closing(text, 'dataSet', m.index)).replace(/<item\s[^>]*xsi:type="DataSet[^"]*"[\s\S]*?<\/item>/g, '');
    const q = /<query>([\s\S]*?)<\/query>/.exec(own);
    out.push({ type: m[1], name: tagText(own, 'name') || '', query: q ? unescape(q[1]) : null, dataSource: tagText(own, 'dataSource') });
  }
  return out;
}

export function checkDcs(text, meta) {
  const out = [];
  if (!text || !/<DataCompositionSchema[\s>]/.test(text)) return out;
  const lineAt = (offset) => text.slice(0, offset).split('\n').length;
  const DcsExpr = globalThis.DcsExpr || null;

  // Data sets: their names, fields and queries (a union's members are data sets too).
  const sets = [];
  for (const m of text.matchAll(/<dataSet\s[^>]*xsi:type="([^"]+)"[^>]*>/g)) {
    const from = m.index;
    const end = closing(text, 'dataSet', from);
    const block = text.slice(from, end);
    const own = block.replace(/<item\s[^>]*xsi:type="DataSet[^"]*"[\s\S]*?<\/item>/g, '');
    const fields = [...own.matchAll(/<field\s[^>]*xsi:type="DataSetField(?:Field|Folder|NestedDataSet)"[^>]*>([\s\S]*?)<\/field>/g)]
      .map((f) => ({ dataPath: tagText(f[1], 'dataPath'), field: innerField(f[1]), at: from + f.index }));
    const q = /<query>([\s\S]*?)<\/query>/.exec(own);
    const src = /<dataSource>([^<]*)<\/dataSource>/.exec(own);
    sets.push({ type: m[1], name: tagText(own, 'name') || '', fields, query: q ? unescape(q[1]) : null, queryAt: q ? from + q.index + '<query>'.length : 0, at: from,
      dataSource: src ? { name: unescape(src[1]).trim(), at: from + src.index } : null });
  }
  for (const m of text.matchAll(/<item\s[^>]*xsi:type="(DataSet(?:Query|Object))"[^>]*>/g)) {
    const end = closing(text, 'item', m.index);
    const block = text.slice(m.index, end);
    const fields = [...block.matchAll(/<field\s[^>]*xsi:type="DataSetField(?:Field|Folder)"[^>]*>([\s\S]*?)<\/field>/g)]
      .map((f) => ({ dataPath: tagText(f[1], 'dataPath'), field: innerField(f[1]), at: m.index + f.index }));
    const q = /<query>([\s\S]*?)<\/query>/.exec(block);
    sets.push({ type: m[1], name: tagText(block, 'name') || '', fields, query: q ? unescape(q[1]) : null, queryAt: q ? m.index + q.index + '<query>'.length : 0, at: m.index });
  }

  // The schema's fields: of the data sets, calculated, resources; parameters.
  const calculated = [...text.matchAll(/<calculatedField>([\s\S]*?)<\/calculatedField>/g)].map((m) => ({ dataPath: tagText(m[1], 'dataPath'), expression: tagText(m[1], 'expression'), at: m.index }));
  const totals = [...text.matchAll(/<totalField>([\s\S]*?)<\/totalField>/g)].map((m) => ({ dataPath: tagText(m[1], 'dataPath'), expression: tagText(m[1], 'expression'), at: m.index }));
  const parameters = [...text.matchAll(/<parameter>([\s\S]*?)<\/parameter>/g)]
    .map((m) => {
      const types = [...(tagText(m[1], 'valueType') || '').matchAll(/<(?:v8:)?Type>(xs:[^<]+)<\/(?:v8:)?Type>/g)].map(t => t[1]);
      const type = types.length === 1 ? ({ 'xs:dateTime': 'date', 'xs:decimal': 'number', 'xs:string': 'string', 'xs:boolean': 'boolean' })[types[0]] : null;
      return { name: tagText(m[1], 'name'), expression: tagText(m[1], 'expression'), type, at: m.index };
    });
  const params = parameters.map((p) => p.name).filter(Boolean);
  const declared = new Set(params.map((x) => x.toLowerCase()));
  const paths = new Map();
  const addPath = (p) => { if (p) paths.set(p.toLowerCase(), p); };
  // A field by its path, and by its name in the data set (a link's expressions name it so).
  for (const s of sets) for (const f of s.fields) { addPath(f.dataPath); addPath(f.field); }
  // A query data set fills its fields from the query's columns (autoFillFields): each is a field;
  // the query's parameters are the schema's too.
  for (const s of sets) {
    if (!s.query) continue;
    s.columns = queryColumns(s.query, true);
    if (s.columns) for (const c of s.columns.values()) addPath(c);
    for (const m of s.query.matchAll(/&([\p{L}_][\p{L}\d_]*)/gu)) params.push(m[1]);
  }
  for (const c of calculated) addPath(c.dataPath);
  for (const t of totals) addPath(t.dataPath);
  // Each data set's own names; a set with none (an empty union, a table the code gives) is filled by
  // the code that runs the schema: what names its fields is not checked then.
  for (const s of sets) s.own = new Set([...s.fields.flatMap((f) => [f.dataPath, f.field]), ...(s.columns ? s.columns.keys() : [])].filter(Boolean).map((x) => x.toLowerCase()));
  const open = sets.some((s) => !s.own.size);
  const fieldMiss = (d) => /^Поле «/.test(d.message);
  const env = (context) => ({ context, fields: [...paths.values()].map((p) => ({ path: p })), parameters: params.map((name) => ({ name })),
    isFunction: meta?.dcsFunction, isModule: meta?.dcsModule });

  // Data sources of the data sets.
  const sources = new Map([...text.matchAll(/<dataSource>\s*<name>([^<]*)<\/name>/g)].map((m) => [unescape(m[1]).trim().toLowerCase(), unescape(m[1]).trim()]));
  for (const s of sets) {
    if (!s.dataSource || !s.dataSource.name || sources.has(s.dataSource.name.toLowerCase())) continue;
    out.push({ message: 'Набор данных ' + s.name + ': источник данных не найден (' + s.dataSource.name + ')', line: lineAt(s.dataSource.at), kind: 'runtime', name: s.dataSource.name, candidates: () => [...sources.values()] });
  }

  // The queries.
  for (const s of sets) {
    if (!s.query) continue;
    const baseLine = lineAt(s.queryAt);
    const r = checkQuery(s.query, meta, { whole: true });
    if (r.syntax) {
      // Braces of the schema ({ГДЕ …}, {ХАРАКТЕРИСТИКИ …}) the parser keeps opaque; its error is the text's.
      out.push({ message: 'Ошибка в тексте запроса набора ' + s.name + ': ' + r.syntax.message, line: baseLine + r.syntax.line - 1, kind: 'runtime' });
      continue;
    }
    for (const p of r.problems) out.push({ message: 'Ошибка в тексте запроса набора ' + s.name + ': ' + p.message, line: baseLine + p.line - 1, kind: 'runtime', name: p.name, candidates: p.candidates });
    // A parameter of the query the schema does not declare.
    for (const [l, name] of r.params) {
      if (declared.has(l) || /[#%]/.test(name)) continue;
      const at = s.query.toLowerCase().indexOf('&' + l);
      out.push({ message: 'Ошибка в тексте запроса набора ' + s.name + ': параметр &' + name + ' не объявлен в схеме', line: baseLine + (at < 0 ? 0 : s.query.slice(0, at).split('\n').length - 1), kind: 'runtime', name, candidates: () => params });
    }
  }

  // An empty expression of a resource: the platform fails the whole report with «Синтаксическая ошибка» (8.3.27).
  for (const t of totals) {
    if (String(t.expression || '').trim()) continue;
    out.push({ message: 'Ошибка в выражении ресурса ' + t.dataPath + ': выражение пустое, отчёт не сформируется («Синтаксическая ошибка»); чтобы ресурс не выводился в группировке, напишите NULL', line: lineAt(t.at), kind: 'runtime' });
  }

  // Expressions.
  if (DcsExpr) {
    const exprs = [
      ...calculated.map((c) => ({ text: c.expression, at: c.at, what: 'вычисляемого поля ' + c.dataPath, context: 'calculated' })),
      ...totals.map((t) => ({ text: t.expression, at: t.at, what: 'ресурса ' + t.dataPath, context: 'resource', self: t.dataPath })),
      ...parameters.map((p) => ({ text: p.expression, at: p.at, what: 'параметра ' + p.name, context: 'parameter', parameter: p.name })),
    ];
    // A resource of a name no data set or calculated field has reads no field of its own name.
    const fieldsOf = new Set([...sets.flatMap((s) => [...s.own]), ...calculated.map((c) => String(c.dataPath || '').toLowerCase())]);
    const envOf = (e) => {
      const x = env(e.context);
      // Parameter values are computed before data sets: only other parameters are visible.
      if (e.context === 'parameter') {
        x.fields = [];
        x.parameters = parameters.filter((p) => p.name && p.name.toLowerCase() !== String(e.parameter || '').toLowerCase());
        x.queryParameter = sets.some(s => s.query && [...s.query.matchAll(/&([\p{L}_][\p{L}\d_]*)/gu)].some(m => m[1].toLowerCase() === String(e.parameter || '').toLowerCase()));
      }
      if (e.self && !fieldsOf.has(e.self.toLowerCase())) x.fields = x.fields.filter((f) => f.path.toLowerCase() !== e.self.toLowerCase());
      return x;
    };
    for (const e of exprs) {
      if (!e.text) continue;
      for (const d of DcsExpr.check(e.text, envOf(e))) {
        if (d.severity === 'info' || (e.context !== 'parameter' && open && fieldMiss(d))) continue;
        const warning = d.tolerated || d.conditional;
        out.push({ message: (warning ? 'Предупреждение' : 'Ошибка') + ' в выражении ' + e.what + ': ' + d.message, line: lineAt(e.at), kind: 'runtime',
          ...(warning ? { severity: 'warning', ...(d.conditional ? { certain: false } : {}) } : {}) });
      }
    }
  }

  // Links of data sets.
  const setNames = new Map(sets.map((s) => [s.name.toLowerCase(), s.name]));
  for (const m of text.matchAll(/<dataSetLink>([\s\S]*?)<\/dataSetLink>/g)) {
    for (const tag of ['sourceDataSet', 'destinationDataSet']) {
      const n = tagText(m[1], tag);
      if (n && !setNames.has(n.toLowerCase())) out.push({ message: 'Связь наборов: набор данных не найден (' + n + ')', line: lineAt(m.index), kind: 'runtime', name: n, candidates: () => [...setNames.values()] });
    }
    if (DcsExpr) for (const [tag, setTag] of [['sourceExpression', 'sourceDataSet'], ['destinationExpression', 'destinationDataSet']]) {
      const x = tagText(m[1], tag);
      // A link's expression names the fields of its own data set.
      const set = sets.find((s) => s.name.toLowerCase() === String(tagText(m[1], setTag) || '').toLowerCase());
      if (!x || !set || !set.own.size) continue;
      const fields = [...set.own].map((path) => ({ path }));
      for (const d of DcsExpr.check(x, { context: 'link', fields, parameters: params.map((name) => ({ name })) })) if (d.severity !== 'info') out.push({ message: 'Связь наборов: ' + d.message + ' (' + x + ')', line: lineAt(m.index), kind: 'runtime' });
    }
  }

  // Fields of the settings variants.
  const characteristics = sets.some((s) => s.query && /\{\s*(ХАРАКТЕРИСТИКИ|CHARACTERISTICS)/i.test(s.query));
  const complete = !open && !characteristics && !/<nestedSchema\b/.test(text) && sets.every((s) => !s.query || s.columns);
  if (complete) {
    const SYSTEM = /^(СистемныеПоля|SystemFields|ПараметрыДанных|DataParameters|ПользовательскиеПоля|UserFields)\./i;
    const known = (f) => {
      if (SYSTEM.test(f)) return true;
      const parts = f.split('.');
      // A field, or a field through one (Номенклатура.Артикул).
      for (let i = parts.length; i > 0; i--) if (paths.has(parts.slice(0, i).join('.').toLowerCase())) return true;
      return false;
    };
    const re = /<dcsset:(field|left|right)(\s[^>]*)?>([^<]*)<\/dcsset:\1>/g;
    for (const m of text.matchAll(re)) {
      if (m[1] !== 'field' && !/xsi:type="dcscor:Field"/.test(m[2] || '')) continue;
      const f = unescape(m[3]).trim();
      if (!f || /[#%]/.test(f) || known(f)) continue;
      // The platform leaves a field it does not find out of the report, and working schemas keep fields of
      // earlier versions or ones the code adds: such a field is a warning; an error is a field no code adds —
      // a Russian word with a Latin letter that looks the same (Наценкa).
      const what = m[1] === 'field' ? 'Поле' : 'Поле отбора';
      const warning = !lookalike(f);
      out.push({ message: 'Настройки: ' + what + ' «' + f + '» не найдено в схеме' + (warning ? ' (платформа пропустит его в отчёте)' : ''), line: lineAt(m.index), kind: 'runtime', name: f, candidates: () => [...paths.values()], ...(warning ? { severity: 'warning' } : {}) });
    }
  }

  return out;
}

// A Cyrillic word with Latin letters of the same look (Наценкa, Сумма with a Latin «С»).
export const lookalike = (f) => f.split('.').some((w) => /[А-Яа-яЁё]/.test(w) && /[A-Za-z]/.test(w) && !/[A-Za-z]/.test(w.replace(/[AaBCcEeHKMOoPpTXxy]/g, '')));

// The end of the element that opens at `from`, nested ones of the same tag counted.
function closing(text, tag, from) {
  const re = new RegExp('<(/?)' + tag + '(?:\\s[^>]*)?(/?)>', 'g');
  re.lastIndex = from;
  let depth = 0, m;
  while ((m = re.exec(text))) {
    if (m[2]) { if (depth === 0) return re.lastIndex; continue; }
    depth += m[1] ? -1 : 1;
    if (depth === 0) return re.lastIndex;
  }
  return text.length;
}

// The columns of a query: the aliases (or last names) of its first statement's fields; null when the
// text names them in a way the parser does not show (*, braces of the schema).
function queryColumns(query) {
  const r = qsParse(query);
  if (r.error || !r.model.queries.length) return null;
  const cols = new Map();
  for (const q of r.model.queries) {
    if (q.type !== 'Select' || q.into) continue;
    for (const f of q.fields || []) {
      const e = f.expression;
      let name = f.alias;
      if (!name && e && e.type === 'CompoundIdentifier') name = e.parts[e.parts.length - 1];
      if (!name && e && e.type === 'Identifier') name = e.name;
      if (name === '*' || (e && e.type === 'CompoundIdentifier' && e.parts[e.parts.length - 1] === '*')) return null;
      if (name) cols.set(String(name).toLowerCase(), String(name));
    }
  }
  return cols.size ? cols : null;
}

// The query column of a data set field: its <field> inside the block whose own </field> the match stopped at.
function innerField(block) {
  const m = /<field>([^<]*)/.exec(block);
  return m ? unescape(m[1]).trim() : null;
}
