// What a variable holds at a line, for the editor's hover and completion: the
// method run by the interpreter up to the line (query texts assembled, their
// columns typed by the metadata), the value's composition summed up.
//
//   valueShapeAt(index, { rel, owner, line, variable, limit }) -> shape | null
//   shape: { type, part: 'fields' | 'columns' | 'items', list: [{ name, type, text }], total, more, rows, exact }
//     fields: a query selection's or a structure's; columns: a query result's or a value table's;
//     items: an array's, a value list's or a map's (text: the value, name: a map's key);
//     total: the count of all of them, more: how many past limit are left out; rows: a table's row
//     count when known; exact: false when the count depends on conditions the analysis left open
//     (an item added under one, a loop whose rounds it does not know).
//     A query's fields and columns are exact: the text gives them.
//   null: the value is not a collection, or the analysis does not know it.
//
//   queryFieldsAt(index, { rel, owner, line, variable }) -> [{ name, type, types }] | null
//   the fields of the query selection the variable holds: completion after `Выборка.`.
import { evaluateAt } from './query-from-code.mjs';
import { show, valueTypeName } from './form-interpreter.mjs';
import { numberText, dateText } from './mocks.mjs';
import { queryColumnsBudget, editorType } from './dcs-object-sets.mjs';
import { dosTableColumns } from './query-result-types.mjs';

const SHAPE_LIMIT = 20;

// The value and whether the run took answers to questions it could not decide (open).
function shapeValue(index, { rel, owner = '', line, variable }) {
  if (!variable) return null;
  const out = {};
  const r = evaluateAt(index, { rel, owner, line, variable, engine: 'interpreter', budget: { queryColumns: queryColumnsBudget(index), strict: false }, _out: out });
  if (!r.found || r.error) return null;
  const open = ['conditions', 'otherConditions', 'values', 'otherValues'].some((k) => (r[k] || []).length);
  return { v: shapeForce(out.value), open };
}

function shapeForce(v) {
  while (v && v.k === 'lazy' && v.done) v = v.value;
  return v;
}

// A type description as the hover shows it: Строка(50), СправочникСсылка.X, the others by name.
function shapeTypeText(td) {
  if (!td) return '';
  const skipped = [];
  return [editorType(td, skipped), ...skipped].filter(Boolean).join(', ') || td.text || '';
}

// A value in one line: a primitive as it is, a collection by its type and size.
function shapeValueText(v) {
  v = shapeForce(v);
  if (!v) return '?';
  if (v.k === 'str') return JSON.stringify(v.v.length > 80 ? v.v.slice(0, 80) + '…' : v.v);
  if (v.k === 'num') return numberText(v.v);
  if (v.k === 'date') return dateText(v.v);
  if (v.k === 'unknown') return v.td ? '? ' + shapeTypeText(v.td) : '?';
  if (v.k === 'struct' && v.listItem) return shapeValueText(v.map.get('значение')?.value);
  const type = valueTypeName(v);
  if (v.k === 'array') return (type || 'Массив') + ' (' + v.items.length + ')';
  if (v.k === 'struct') return (type || 'Структура') + ' (' + v.map.size + ')';
  return show(v);
}

function shapeList(list, limit) {
  return { list: list.slice(0, limit), total: list.length, more: Math.max(0, list.length - limit) };
}

export function valueShapeAt(index, job) {
  const got = shapeValue(index, job);
  const v = got && got.v;
  const limit = job.limit || SHAPE_LIMIT;
  if (!v || typeof v !== 'object') return null;
  const exactOf = (conds) => !got.open && !(conds || []).some((c) => c != null);
  if (v.queryColumns && (v.type === 'ВыборкаИзРезультатаЗапроса' || v.type === 'РезультатЗапроса')) {
    const list = v.queryColumns.map((c) => ({ name: c.name, type: shapeTypeText(c.td) }));
    return { type: v.type, part: v.type === 'РезультатЗапроса' ? 'columns' : 'fields', exact: true, ...shapeList(list, limit) };
  }
  if (v.k === 'array' && v.valueTable) {
    const list = dosTableColumns(v).map((c) => ({ name: c.name, type: shapeTypeText(c.td) }));
    const exact = exactOf(v.conds) && !v.rowsUnknown && !v.columns.has('*');
    return { type: 'ТаблицаЗначений', part: 'columns', exact, ...(v.rowsUnknown ? {} : { rows: v.items.length }), ...shapeList(list, limit) };
  }
  if (v.k === 'array' && (!v.tabular || v.valueList)) {
    const list = v.items.map((x) => {
      const item = shapeForce(x);
      const shown = item && item.k === 'struct' && item.listItem ? shapeForce(item.map.get('представление')?.value) : null;
      return { text: shapeValueText(item), ...(shown && shown.k === 'str' && shown.v ? { name: shown.v } : {}) };
    });
    return { type: valueTypeName(v) || 'Массив', part: 'items', exact: exactOf(v.conds) && !v.openList, ...shapeList(list, limit) };
  }
  if (v.k === 'struct' && !v.ofData && !v.listItem && !v.dcsType && !(v.owner && (v.owner.valueTable || v.owner.treeRows))) {
    const list = [...v.map.values()].map((f) => ({ name: String(f.name), text: shapeValueText(f.value) }));
    return { type: valueTypeName(v) || 'Структура', part: v.isMap ? 'items' : 'fields', exact: exactOf(), ...shapeList(list, limit) };
  }
  // A row of a value table: its columns, with the values the analysis knows.
  if (v.k === 'struct' && v.owner && v.owner.valueTable) {
    const list = dosTableColumns(v.owner).map((c) => {
      const f = v.map.get(c.name.toLowerCase());
      return { name: c.name, type: shapeTypeText(c.td), ...(f ? { text: shapeValueText(f.value) } : {}) };
    });
    return { type: 'СтрокаТаблицыЗначений', part: 'fields', exact: exactOf(), ...shapeList(list, limit) };
  }
  return null;
}

export function queryFieldsAt(index, job) {
  const v = shapeValue(index, job)?.v;
  if (!v || !v.queryColumns || v.type !== 'ВыборкаИзРезультатаЗапроса') return null;
  return v.queryColumns.map((c) => ({ name: c.name, type: shapeTypeText(c.td), types: (c.td && c.td.types) || [] }));
}
