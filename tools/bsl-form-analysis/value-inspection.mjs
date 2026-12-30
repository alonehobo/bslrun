// Read-only result transport for the debugger's existing value inspector.
// Only value data is exported, never analyzer closures, frames or modules.
import { decText } from './bsl-builtins.mjs';
import { binBase64 } from './bsl-binary.mjs';
import { dateText, refTypeOf } from './mocks.mjs';
import { metadataRuntimeTypeName } from './object-meta.mjs';
import { lookXml } from './bsl-tabdoc-look.mjs';

export function inspectionPack(value, { maxNodes = 100000, maxEdges = 500000, maxText = 32 * 1024 * 1024, host = null } = {}) {
  const nodes = [], ids = new Map(); let edges = 0, textSize = 0;
  const text = s => { s = String(s ?? ''); textSize += s.length * 2; if (textSize > maxText) throw Error('Результат превышает лимит объёма просмотра'); return s; };
  const scalar = (k, v) => ({ k, v });
  const qualifier = (type, q) => ({ k: 'rec', type, props: new Map(), q });
  function visit(v) {
    if (++edges > maxEdges) throw Error('Результат превышает лимит связей просмотра');
    if (v?.k === 'lazy' && v.done) v = v.value;
    if (!v || typeof v !== 'object') v = scalar(v == null ? 'undef' : typeof v === 'number' ? 'num' : typeof v === 'boolean' ? 'bool' : 'str', v);
    if (ids.has(v)) return ids.get(v);
    if (nodes.length >= maxNodes) throw Error('Результат превышает лимит элементов просмотра');
    const id = nodes.length; ids.set(v, id);
    const n = { id, type: '', pres: '', fields: [], items: [] }; nodes.push(n);
    const field = (name, child) => n.fields.push([text(name), visit(child)]);
    const primitives = { str: 'Строка', num: 'Число', bool: 'Булево', date: 'Дата', undef: 'Неопределено', null: 'NULL', type: 'Тип' };
    if (primitives[v.k]) {
      n.type = primitives[v.k]; n.scalar = v.k;
      if (v.k === 'num') n.value = text(v.d != null ? decText(v.d, v.s, '.', '') : String(v.v));
      else if (v.k === 'date') { const d = String(v.v || '00010101000000'); n.value = text(/^\d{14}$/.test(d) ? d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6,8)+'T'+d.slice(8,10)+':'+d.slice(10,12)+':'+d.slice(12,14) : d); }
      else if (v.k === 'type') n.value = text(v.name || v.text || v.v);
      else if (v.k === 'str') n.value = text(v.v);
      else if (v.k === 'bool') n.value = !!v.v;
      n.pres = v.k === 'bool' ? (v.v ? 'Истина' : 'Ложь') : v.k === 'date' ? dateText(v.v) : String(n.value ?? n.type).slice(0,240);
    } else if (v.k === 'typedesc') {
      n.type = 'ОписаниеТипов'; n.pres = text(v.text || (v.types || []).join(', ') || 'Произвольный');
      field('Типы', { k: 'array', items: (v.types || []).map(name => /^⟨/.test(name) ? { k: 'unknown', text: name } : { k: 'type', name }) });
      if (v.q?.num) field('КвалификаторыЧисла', qualifier('КвалификаторыЧисла', v.q.num));
      if (v.q?.str) field('КвалификаторыСтроки', qualifier('КвалификаторыСтроки', v.q.str));
      if (v.q?.date) field('КвалификаторыДаты', qualifier('КвалификаторыДаты', { date: v.q.date }));
    } else if (v.k === 'array') {
      n.type = v.valueTable ? 'ТаблицаЗначений' : v.treeRows ? 'КоллекцияСтрокДереваЗначений' : v.valueList ? 'СписокЗначений' : v.fixed ? 'ФиксированныйМассив' : 'Массив';
      n.items = (v.items || []).map(visit);
      n.columns = [...(v.columns || [])].map(([name]) => text(v.columnNames?.get(name) || name));
      if (v.valueTable) field('Колонки', { k: 'rec', type: 'КоллекцияКолонокТаблицыЗначений', vt: v });
      n.pres = n.type;
    } else if (v.k === 'struct') {
      n.type = v.dcsType || (v.isMap ? (v.fixed ? 'ФиксированноеСоответствие' : 'Соответствие') : v.owner?.treeRows ? 'СтрокаДереваЗначений' : v.owner?.valueTable ? 'СтрокаТаблицыЗначений' : v.listItem ? 'ЭлементСпискаЗначений' : v.fixed ? 'ФиксированнаяСтруктура' : 'Структура');
      if (v.isMap) for (const f of v.map.values()) {
        const entry = { k: 'rec', type: 'КлючИЗначение', props: new Map([['Ключ', f.key], ['Значение', f.value]]) }; n.items.push(visit(entry));
      } else for (const f of v.map.values()) field(f.name, f.value);
      if (v.treeChildren) field('Строки', v.treeChildren);
      if (v.owner?.parentRow) field('Родитель', v.owner.parentRow);
      if (v.open) n.note = 'Часть свойств неизвестна анализатору';
      n.pres = n.type;
    } else if (v.k === 'rec') {
      n.type = text(v.type || 'Объект'); n.pres = text(v.shown || n.type);
      for (const [name, child] of v.props || []) field(v.names?.get(name) || name, child);
      if (v.q && /^Квалификаторы/.test(v.type)) {
        const names = { digits: 'Разрядность', frac: 'РазрядностьДробнойЧасти', length: 'Длина' };
        for (const [key, name] of Object.entries(names)) if (key in v.q) field(name, scalar('num', v.q[key]));
        if ('nonNegative' in v.q) field('ДопустимыйЗнак', { k: 'enum', text: 'ДопустимыйЗнак.' + (v.q.nonNegative ? 'Неотрицательный' : 'Любой') });
        if ('fixed' in v.q) field('ДопустимаяДлина', { k: 'enum', text: 'ДопустимаяДлина.' + (v.q.fixed ? 'Фиксированная' : 'Переменная') });
        if ('date' in v.q) field('ЧастиДаты', { k: 'enum', text: 'ЧастиДаты.' + ({ Date: 'Дата', Time: 'Время', DateTime: 'ДатаВремя' }[v.q.date] || v.q.date) });
      }
      if (v.vt && /^КоллекцияКолонок/.test(v.type)) {
        n.type = 'КоллекцияКолонокТаблицыЗначений'; n.pres = n.type; n.indexed = true;
        n.items = [...(v.vt.columns || [])].map(([name, type]) => visit({ k: 'rec', type: 'КолонкаТаблицыЗначений', props: new Map([
          ['Имя', scalar('str', v.vt.columnNames?.get(name) || name)],
          ['ТипЗначения', v.vt.columnTypes?.get(name) || { k: 'typedesc', types: type ? [type] : [], text: type || 'Произвольный' }]
        ]) }));
      }
      if (v.treeTop) field('Строки', v.treeTop);
      if (v.type === 'Запрос') {
        // The text as the code left it: a computed value may still be wrapped (lazy), as the tree's «Текст» shows it.
        const own = v.props?.get('текст') || v.props?.get('Текст'); const shown = own?.k === 'lazy' && own.done ? own.value : own;
        n.queryText = text(shown?.k === 'str' ? shown.v : ''); const paramName = (name) => v.paramNames?.get(name) || name;
        n.params = [...(v.params || [])].map(([name, child]) => [text(paramName(name)), visit(child)]);
        field('Параметры', {k:'struct',map:new Map([...(v.params||[])].map(([name,value])=>[name.toLowerCase(),{name:paramName(name),value}]))});
      }
      const resultTable = v.resultTable || (Array.isArray(v.result) && v.result.every(row=>row instanceof Map) && {k:'array',valueTable:true,columns:new Map(v.result.length?[...v.result[0].keys()].map(name=>[name,null]):[]),items:v.result.map(row=>({k:'struct',map:new Map([...row].map(([name,value])=>[name.toLowerCase(),{name,value}]))}))});
      if (resultTable) { n.table = visit(resultTable); field('Таблица результата', resultTable); }
      if (v.bytes) { n.binary = text(binBase64(v.bytes, false)); n.byteSize = v.bytes.length; }
      // The rows of a tabular section, the records of a set.
      if (v.items && v.items.length) n.items = v.items.map(visit);
      // An object with a state: what it holds or the text it makes (host: the analyzer's side of it).
      if (host && v.host) {
        const ask = (what) => { try { return v.host[what] ? v.host[what](host, v) : null; } catch { return null; } };
        const own = ask('fields'), items = ask('items'), shown = v.type === 'ТабличныйДокумент' ? null : ask('describe');
        const has = (name) => n.fields.some((f) => f[0].toLowerCase() === name.toLowerCase());
        for (const [name, child] of own || []) if (!has(name)) field(name, child || { k: 'unknown', text: name });
        if (items && items.length && !n.items.length) n.items = items.map(visit);
        if (shown && shown.text && !has('Текст')) field('Текст', scalar('str', shown.text));
      }
      // A spreadsheet document: what the viewer of templates draws.
      if (v.type === 'ТабличныйДокумент' && v.state) { const sheet = lookXml(v); if (sheet) n.sheet = text(sheet); }
      const written = typeof v.docText === 'string' ? v.docText : v.templateText;
      if (written) field('Текст', scalar('str', written));
      if (v.stored) field('Значение', v.stored);
    } else if (v.k === 'promise') {
      n.type = 'Обещание'; n.pres = n.type; field('Значение', v.value || scalar('undef'));
      if (v.error) field('Ошибка', scalar('str', v.error));
    } else if (v.k === 'mdenum' || v.k === 'enum') {
      const enumType = v.k === 'enum' && !v.mock && v.field == null && /^[\p{L}_][\p{L}\p{N}_]*\.[\p{L}\p{N}_]+$/u.test(v.text || '') ? v.text.split('.')[0] : '';
      n.type = text(v.dynamicRef?.type || (v.k === 'mdenum' ? refTypeOf(v.text || '') || 'Ссылка' : enumType || 'Значение перечисления')); n.pres = text(v.text || v.name || n.type);
      if (v.dynamicRef) n.ref = { type: text(v.dynamicRef.type), xml: text(v.dynamicRef.xml) };
    } else {
      const types = (v.declaredTypes || []).map(t => metadataRuntimeTypeName(t) || t);
      n.type = types.length ? text([...new Set(types)].join(' | ')) : 'Неизвестное значение';
      n.unavailable = true; n.pres = '? ' + text(v.path || v.text || v.k || '');
      n.note = 'Анализатор не располагает значением';
    }
    return id;
  }
  return { format: 'bsl-inspection-1', root: visit(value), nodes };
}
