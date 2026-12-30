// Versioned, identity-preserving heap transport. Object ids are local to one
// graph; equal contents never imply equal mutable objects.
export function ddPackGraph(root, encodePrimitive, limit = 5000) {
  const nodes = [], objects = [], ids = new Map();
  let edges = 0;
  const visit = (v) => {
    if (++edges > limit * 10) throw new Error('Граф превышает лимит связей');
    if (!v || !['array', 'struct', 'rec'].includes(v.k)) return encodePrimitive(v);
    if (ids.has(v)) return { k: 'node', id: ids.get(v) };
    if (nodes.length >= limit) throw new Error('Граф превышает лимит объектов');
    const id = nodes.length;
    ids.set(v, id); objects.push(v);
    const n = { id, kind: '', fixed: !!v.fixed };
    nodes.push(n);
    if (v.dynamicInitial) n.incompleteIdentity = true;
    if (v.k === 'array') {
      if (v.treeRows || v.valueList || v.ofItem || v.dcsItems || v.queryParams) throw new Error('Коллекция не поддерживается снимком графа');
      if (v.conds?.some(Boolean)) throw new Error('Снимок содержит условные значения');
      n.kind = v.valueTable ? 'table' : 'array';
      n.items = v.items.map(visit);
      if (v.valueTable) n.columns = [...(v.columns || [])].map(([name, type]) => ({ name: v.columnNames?.get(name) || name,
        title: v.columnTitles?.get(name) || '', types: v.columnTypes?.get(name)?.types || (type ? [type] : []), q: v.columnTypes?.get(name)?.q || {} }));
    } else if (v.k === 'struct') {
      if (v.open || v.dcsType || v.ofData) throw new Error('Неполная структура не является снимком');
      n.kind = v.isMap ? 'map' : v.owner?.valueTable ? 'row' : 'struct';
      n.fields = [...v.map.values()].map((f) => v.isMap ? [visit(f.key), visit(f.value)] : [f.name, visit(f.value)]);
      if (n.kind === 'row') n.table = visit(v.owner);
    } else if (['ВременныеТаблицыЗапроса', 'ВременнаяТаблицаЗапроса'].includes(v.type)) {
      n.kind = 'temporary-view'; n.manager = visit(v.manager); n.name = v.tableName || '';
    } else if (v.type === 'МенеджерВременныхТаблиц') {
      n.kind = 'temporary-manager'; n.closed = !!v.closed;
      n.tables = [...v.tables].map(([name, value]) => [name, visit(value)]);
    } else if (v.type === 'Запрос') {
      n.kind = 'query';
      n.fields = [...v.props].map(([name, value]) => [name, visit(value)]);
      n.params = [...v.params].map(([name, value]) => [name, visit(value)]);
    } else if (v.resultTable) {
      n.kind = v.type === 'ВыборкаИзРезультатаЗапроса' ? 'selection' : 'query-result';
      n.table = visit(v.resultTable); n.pos = v.pos ?? -1;
    } else throw new Error('Объект не поддерживается снимком: ' + v.type);
    return { k: 'node', id };
  };
  return { wire: { format: 'bsl-graph-1', root: visit(root), nodes }, objects };
}

export function ddDecodeGraph(wire, decodePrimitive, keyOf, { reuse = [], namespace = 'graph', limit = 5000 } = {}) {
  if (wire?.format !== 'bsl-graph-1' || !Array.isArray(wire.nodes) || wire.nodes.length > limit) throw new Error('Неверный формат снимка графа');
  const kinds = new Set(['array', 'table', 'struct', 'map', 'row', 'query', 'query-result', 'selection', 'temporary-manager', 'temporary-view']);
  const objects = wire.nodes.map((n, i) => {
    if (n.id !== i || !kinds.has(n.kind)) throw new Error('Неверный объект снимка');
    const k = ['array', 'table'].includes(n.kind) ? 'array' : ['query', 'query-result', 'selection', 'temporary-manager', 'temporary-view'].includes(n.kind) ? 'rec' : 'struct';
    if (reuse[i] && reuse[i].k !== k) throw new Error('Тип объекта изменился при переносе');
    if (reuse[i]) {
      const old = reuse[i];
      const oldKind = old.k === 'array' ? (old.valueTable ? 'table' : 'array') : old.k === 'struct' ? (old.isMap ? 'map' : old.owner?.valueTable ? 'row' : 'struct')
        : ({ 'Запрос': 'query', 'РезультатЗапроса': 'query-result', 'ВыборкаИзРезультатаЗапроса': 'selection', 'МенеджерВременныхТаблиц': 'temporary-manager', 'ВременнаяТаблицаЗапроса': 'temporary-view', 'ВременныеТаблицыЗапроса': 'temporary-view' })[old.type];
      if (oldKind !== n.kind || !!old.fixed !== !!n.fixed) throw new Error('Тип исходного объекта изменился при переносе');
    }
    return reuse[i] || { k, dynamicObjectId: namespace + ':' + i };
  });
  const value = (v) => {
    if (v?.k === 'node') {
      if (!Number.isInteger(v.id) || v.id < 0 || v.id >= objects.length) throw new Error('Неверная ссылка в снимке');
      return objects[v.id];
    }
    return decodePrimitive(v);
  };
  // Validate all references before changing any reused object.
  const prepared = wire.nodes.map((n) => ({ n, items: n.items?.map(value),
    fields: n.fields?.map(([name, v]) => [n.kind === 'map' ? value(name) : name, value(v)]),
    params: n.params?.map(([name, v]) => [name, value(v)]), tables: n.tables?.map(([name, v]) => [name, value(v)]),
    manager: n.manager ? value(n.manager) : null, table: n.table ? value(n.table) : null }));
  const root = value(wire.root);
  prepared.forEach(({ n, table, items, fields, tables, manager }) => {
    if (['row', 'selection', 'query-result'].includes(n.kind) && (!table || table.k !== 'array')) throw new Error('Объект без таблицы');
    if (['array', 'table'].includes(n.kind) && !Array.isArray(items)) throw new Error('Массив без элементов');
    if (['struct', 'map', 'row', 'query'].includes(n.kind) && !Array.isArray(fields)) throw new Error('Объект без полей');
    if (n.kind === 'table' && (!Array.isArray(n.columns) || n.columns.some((c) => typeof c.name !== 'string' || !Array.isArray(c.types)))) throw new Error('Неверные колонки таблицы');
    if (n.kind === 'temporary-manager' && (!Array.isArray(tables) || n.tables.some(([name, ref]) => typeof name !== 'string' || wire.nodes[ref?.id]?.kind !== 'table'))) throw new Error('Неверные временные таблицы');
    if (n.kind === 'temporary-view' && (!manager || wire.nodes[n.manager?.id]?.kind !== 'temporary-manager' || typeof n.name !== 'string')) throw new Error('Вид временной таблицы без менеджера');
  });
  prepared.forEach(({ n, items, fields, params, table, tables, manager }, i) => {
    const obj = objects[i];
    obj.fixed = !!n.fixed; obj.dynamicInitial = !!n.incompleteIdentity;
    if (obj.k === 'array') {
      obj.items = items || []; obj.conds = obj.items.map(() => null);
      if (n.kind === 'table') {
        obj.valueTable = true; obj.tabular = true;
        obj.columns = new Map((n.columns || []).map((c) => [c.name.toLowerCase(), c.types?.length === 1 ? c.types[0] : '']));
        obj.columnNames = new Map((n.columns || []).map((c) => [c.name.toLowerCase(), c.name]));
        obj.columnTitles = new Map((n.columns || []).map((c) => [c.name.toLowerCase(), c.title || '']));
        obj.columnTypes = new Map((n.columns || []).map((c) => [c.name.toLowerCase(), { k: 'typedesc', types: c.types || [], q: c.q || {}, text: (c.types || []).join(',') }]));
      }
    } else if (obj.k === 'struct') {
      obj.isMap = n.kind === 'map'; obj.map = new Map();
      for (const [name, v] of fields || []) {
        if (obj.isMap) obj.map.set(keyOf(obj, name), { key: name, name: String(name.v ?? name.k), value: v });
        else obj.map.set(String(name).toLowerCase(), { name: String(name), value: v });
      }
      if (n.kind === 'row') {
        if (!table || table.k !== 'array') throw new Error('Строка без таблицы');
        Object.defineProperty(obj, 'owner', { value: table, configurable: true, writable: true, enumerable: false });
      }
    } else {
      obj.props = new Map(fields || []);
      if (n.kind === 'temporary-view') { obj.type = n.name ? 'ВременнаяТаблицаЗапроса' : 'ВременныеТаблицыЗапроса'; obj.tableName = n.name; obj.manager = manager; }
      else if (n.kind === 'temporary-manager') { obj.type = 'МенеджерВременныхТаблиц'; obj.closed = !!n.closed; obj.tables = new Map(tables || []); }
      else if (n.kind === 'query') { obj.type = 'Запрос'; obj.params = new Map(params || []); }
      else {
        if (!table || table.k !== 'array') throw new Error('Результат запроса без таблицы');
        obj.type = n.kind === 'selection' ? 'ВыборкаИзРезультатаЗапроса' : 'РезультатЗапроса';
        obj.resultTable = table; obj.pos = n.pos;
      }
    }
  });
  for (const obj of objects) {
    if (obj.owner?.valueTable) obj.columns = obj.owner.columns;
    if (obj.resultTable) {
      const rows = obj.resultTable.items.map((r) => new Map([...r.map].map(([name, f]) => [name, f.value])));
      if (obj.type === 'РезультатЗапроса') obj.result = rows; else obj.rows = rows;
    }
  }
  return { root, objects };
}

export function ddValueDisplay(value, encodePrimitive, max = 4000) {
  const ids = new Map(); let length = 0;
  const visit = (v, depth = 0) => {
    if (length >= max || depth > 5) return '…';
    if (v?.k === 'dynamicInput') return 'ещё не прочитано из остановки';
    if (!v || !['array', 'struct', 'rec'].includes(v.k)) {
      try {
        const p = encodePrimitive(v);
        const s = p.k === 'num' ? p.v : p.k === 'str' ? JSON.stringify(p.v) : p.k === 'bool' ? (p.v ? 'Истина' : 'Ложь')
          : p.k === 'undef' ? 'Неопределено' : p.k === 'null' ? 'NULL' : p.k === 'ref' ? p.type + ':' + p.xml : p.v || p.k;
        length += s.length; return s;
      } catch { return v?.text || v?.name || v?.k || '?'; }
    }
    if (ids.has(v)) return '↩#' + ids.get(v);
    const id = ids.size + 1; ids.set(v, id);
    const name = v.k === 'array' ? (v.valueTable ? 'ТаблицаЗначений' : 'Массив') : v.k === 'struct' ? (v.isMap ? 'Соответствие' : v.owner ? 'Строка' : 'Структура') : v.type;
    length += name.length + 10;
    if (v.k === 'array') return name + '#' + id + '[' + v.items.slice(0, 30).map((x) => visit(x, depth + 1)).join(', ') + (v.items.length > 30 ? ', …' : '') + ']';
    if (v.k === 'struct') return name + '#' + id + '{' + [...v.map.values()].slice(0, 30).map((f) => (v.isMap ? visit(f.key, depth + 1) : f.name) + ': ' + visit(f.value, depth + 1)).join(', ') + '}';
    return name + '#' + id;
  };
  return visit(value).slice(0, max);
}
