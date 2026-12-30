// The data set of the form code analysis read from a real 1C infobase: the
// constants, functional options and session parameters the form's code reads,
// the object the form shows and the objects it references. Roles stay as the
// user sets them. No Node or DOM here: the CLI (db-data.mjs) and the viewers'
// data panel both run it over a db-com-server.js session (web/db-com-server.js).

// JSON with non-ASCII escaped: the JScript server reads its input in the console code page.
export const dbAsciiJson = (o) => JSON.stringify(o).replace(/[^ -~]/g, (c) => String.fromCharCode(92) + 'u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

// XML type of a reference -> the query table kind and the data set collection.
const DB_REF_KINDS = {
  CatalogRef: { table: 'Справочник', set: 'Справочники', predefined: true },
  DocumentRef: { table: 'Документ', set: 'Документы' },
  EnumRef: { table: null, set: 'Перечисления' },
  ChartOfCharacteristicTypesRef: { table: 'ПланВидовХарактеристик', set: 'ПланыВидовХарактеристик', predefined: true },
  ChartOfAccountsRef: { table: 'ПланСчетов', set: 'ПланыСчетов', predefined: true },
  ChartOfCalculationTypesRef: { table: 'ПланВидовРасчета', set: 'ПланыВидовРасчета', predefined: true },
  ExchangePlanRef: { table: 'ПланОбмена', set: 'ПланыОбмена' },
  BusinessProcessRef: { table: 'БизнесПроцесс', set: 'БизнесПроцессы' },
  TaskRef: { table: 'Задача', set: 'Задачи' },
};
// The form's owner (Документ.X.Форма.Y) -> its XML reference type.
const DB_OWNER_REF = {
  'справочник': 'CatalogRef', 'документ': 'DocumentRef', 'планвидовхарактеристик': 'ChartOfCharacteristicTypesRef',
  'плансчетов': 'ChartOfAccountsRef', 'планвидоврасчета': 'ChartOfCalculationTypesRef', 'планобмена': 'ExchangePlanRef',
  'бизнеспроцесс': 'BusinessProcessRef', 'задача': 'TaskRef',
};
// The form's owner (its XML reference type) -> the kind db-com-server's newObject makes.
const DB_NEW_KIND = {
  CatalogRef: 'Catalog', DocumentRef: 'Document', ChartOfCharacteristicTypesRef: 'ChartOfCharacteristicTypes',
  ChartOfAccountsRef: 'ChartOfAccounts', ChartOfCalculationTypesRef: 'ChartOfCalculationTypes', ExchangePlanRef: 'ExchangePlan',
  BusinessProcessRef: 'BusinessProcess', TaskRef: 'Task',
};
const DB_EMPTY_UUID = '00000000-0000-0000-0000-000000000000';
// Columns of ВЫБРАТЬ * that are not the object's data.
const DB_SKIP_COLUMNS = new Set(['ссылка', 'версияданных', 'предопределенный', 'имяпредопределенныхданных']);

export function dbRefKind(xmlType) {
  const [kind, name] = String(xmlType).split('.');
  const k = DB_REF_KINDS[kind];
  return k ? { ...k, kind, name } : null;
}

const dbRefKey = (v) => v.type + '|' + v.x;
const dbIsRef = (v) => v && typeof v === 'object' && v.t === 'ref';
const dbIsEmptyRef = (v) => !v.x || v.x === DB_EMPTY_UUID;

// Names of references in the data set's notation: a predefined item by its
// name, an enum value by its name, any other by its presentation (a dot would
// split the name, so it becomes a one-dot leader), the same presentation of
// different objects told apart by the UUID's start.
export class DbRefNamer {
  constructor() { this.names = new Map(); this.taken = new Map(); this.predefined = new Map(); }
  setPredefined(v, name) { this.predefined.set(dbRefKey(v), name); }
  name(v) {
    if (dbIsEmptyRef(v)) return '<пусто>';
    const key = dbRefKey(v);
    if (this.names.has(key)) return this.names.get(key);
    const k = dbRefKind(v.type);
    if (!k) return v.p || v.x;
    let label = k.kind === 'EnumRef' ? v.x : this.predefined.get(key);
    if (!label) label = String(v.p || '').replace(/\./g, '\u2024').replace(/\s+/g, ' ').trim() || v.x.slice(0, 8);
    // Another object named so already (by its presentation, or a predefined
    // name met second): this one gets the UUID's start.
    if (k.kind !== 'EnumRef') {
      const taken = this.taken.get(k.set + '.' + k.name + '.' + label);
      if (taken !== undefined && taken !== key) label += ' #' + v.x.slice(0, 8);
    }
    const full = k.set + '.' + k.name + '.' + label;
    this.taken.set(full, key);
    this.names.set(key, full);
    return full;
  }
}

function dbShowDate(v) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)/.exec(v);
  if (!m || m[1] === '0001') return '<пусто>';
  return `${m[3]}.${m[2]}.${m[1]}` + (m[4] + m[5] + m[6] === '000000' ? '' : ` ${m[4]}:${m[5]}:${m[6]}`);
}

// A value from the COM server -> a data set value; undefined drops it.
export function dbSetValue(v, namer) {
  if (v === null || v === undefined) return '<пусто>';
  if (typeof v !== 'object') return v;
  switch (v.t) {
    case 'ref': return namer.name(v);
    case 'date': return dbShowDate(v.v);
    case 'table': return v.rows.map((r) => Object.fromEntries(v.columns.map((c, i) => [c, dbSetValue(r[i], namer)]).filter(([, x]) => x !== undefined)));
    // A structure (a session parameter of BSP) as an object of its fields; an array as an array.
    case 'struct': return Object.fromEntries(Object.entries(v.fields).map(([k, x]) => [k, dbSetValue(x, namer)]).filter(([, x]) => x !== undefined));
    case 'array': return v.items.map((x) => dbSetValue(x, namer)).filter((x) => x !== undefined);
    // A storage, a UUID: the set has no notation for it, the code keeps it unknown.
    default: return undefined;
  }
}

// The text a field shows for a value, where the set's notation differs from it.
// Numbers are left to the field: their format (digits, grouping) is the
// attribute's, not the base's.
function dbDisplayText(v) {
  if (dbIsRef(v)) return dbIsEmptyRef(v) ? undefined : v.p;
  if (v && v.t === 'date') { const s = dbShowDate(v.v); return s === '<пусто>' ? undefined : s; }
  if (typeof v === 'string' && v) return v;
  return undefined;
}

// Every reference in a value (rows of tables included when asked).
function dbRefsOf(v, out, withTables) {
  if (dbIsRef(v)) { if (!dbIsEmptyRef(v) && dbRefKind(v.type) && dbRefKind(v.type).table) out.push(v); return out; }
  if (withTables && v && v.t === 'table') for (const r of v.rows) for (const x of r) dbRefsOf(x, out, false);
  return out;
}


// ---- collecting the set --------------------------------------------------

// The form's object: its reference from a number, a UUID or the latest one.
async function dbFindObject(source, form, { number, uuid, latest }) {
  const [kind, name] = form.split('.');
  const xmlKind = DB_OWNER_REF[kind.toLowerCase()];
  if (!xmlKind || !(number || uuid || latest)) return null;
  const type = xmlKind + '.' + name;
  const typed = number && DB_UUID.test(number.trim()) ? number.trim() : '';
  if (uuid || typed) return { t: 'ref', type, x: (uuid || typed).toLowerCase() };
  const table = `${DB_REF_KINDS[xmlKind].table}.${name}`;
  const isDoc = xmlKind === 'DocumentRef';
  if (!number) {
    const [ref] = await source.find({ type, latest: true, limit: 1 });
    if (!ref) throw new Error(`${table}: не найден ни один объект`);
    return ref;
  }
  const want = isDoc ? dbParseNumber(number) : { number: number.trim() };
  // A document's number is unique only within its numbering period
  // (the document's NumberPeriodicity): a date picks the period.
  const periodicity = isDoc ? await source.periodicity(name) : null;
  const q = { type, limit: 6, [isDoc ? 'number' : 'code']: want.number };
  const day = want.date || (want.year ? want.year + '-01-01T00:00:00' : '');
  if (day && periodicity !== 'Nonperiodical') {
    // Only a year given while numbers repeat within a smaller period: the year narrows, the date decides.
    [q.from, q.to] = dbPeriodBounds(day, want.year && periodicity !== 'Year' ? 'Year' : periodicity || 'Day');
  }
  const refs = await source.find(q);
  const shown = isDoc ? want.number + (want.date ? ' от ' + dbShowDate(want.date) : want.year ? ' за ' + want.year + ' год' : '') : number.trim();
  if (!refs.length) throw new Error(`${table}: не найден ${isDoc ? 'номер' : 'код'} ${shown}`);
  if (refs.length > 1) {
    const list = refs.slice(0, 5).map((v) => v.p || v.x).join('; ') + (refs.length > 5 ? '; …' : '');
    const how = isDoc
      ? `нумерация ${DB_PERIOD_TEXT[periodicity] || 'с неизвестной периодичностью'}; укажите дату: «${want.number} от ДД.ММ.ГГГГ»`
      : 'коды уникальны не во всём справочнике; укажите уникальный идентификатор ссылки';
    throw new Error(`${table}: ${isDoc ? 'номер' : 'код'} ${shown} найден у нескольких объектов (${list}) — ${how}`);
  }
  return refs[0];
}

const DB_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DB_PERIOD_TEXT = { Year: 'в пределах года', Quarter: 'в пределах квартала', Month: 'в пределах месяца', Day: 'в пределах дня' };

// "00УП-000326 от 23.09.2026 23:59:59", "00УП-000326 23.09.2026", "00УП-000326 от 2026",
// "00УП-000326 2026 г." -> the number and the date (or the year) of the document.
function dbParseNumber(text) {
  const s = String(text).trim();
  const d = /^(.*?\S)\s+(?:от\s+)?(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+\d{1,2}:\d\d(?::\d\d)?)?$/i.exec(s);
  if (d) return { number: d[1], date: `${d[4]}-${d[3].padStart(2, '0')}-${d[2].padStart(2, '0')}T00:00:00` };
  const y = /^(.*?\S)\s+(?:от\s+(\d{4})(?:\s*г\.?)?|(\d{4})\s*г\.?)$/i.exec(s);
  if (y) return { number: y[1], year: y[2] || y[3] };
  return { number: s };
}

// The first and the last second of the Year, Quarter, Month or Day holding a date (YYYY-MM-DDT...).
function dbPeriodBounds(day, unit) {
  const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7)), d = Number(day.slice(8, 10));
  const pad = (n) => String(n).padStart(2, '0');
  const lastDay = (yy, mm) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  let m1 = 1, m2 = 12, d1 = 1, d2 = 31;
  if (unit === 'Quarter') { m1 = Math.floor((m - 1) / 3) * 3 + 1; m2 = m1 + 2; d2 = lastDay(y, m2); }
  else if (unit === 'Month') { m1 = m2 = m; d2 = lastDay(y, m); }
  else if (unit === 'Day') { m1 = m2 = m; d1 = d2 = d; }
  return [`${y}-${pad(m1)}-${pad(d1)}T00:00:00`, `${y}-${pad(m2)}-${pad(d2)}T23:59:59`];
}

// The infobase over a COM connection (web/db-com-server.js): `request(op)` answers
// its requests. Every source answers what collectFormData asks:
//   find({type, number|code, from, to, latest, limit}) -> references, newest first
//   periodicity(documentName) -> Year, Quarter, Month, Day, Nonperiodical or null
//   readObjects(refs of one type, rows) -> [{ref, fields}] as ВЫБРАТЬ * gives them
//   predefined(refs of one type) -> [[ref, name]] of the predefined ones
//   constant(name) -> {value} | null; session(name), fo(name) -> value
//   call({module, method, args, rows}) -> value; newObject({kind, name, rows}) -> fields
// A source without call or session leaves them to the analysis.
export function dbComSource(request) {
  return {
    kind: 'com',
    async find({ type, number, code, from, to, latest, limit = 6 }) {
      const k = dbRefKind(type);
      const isDoc = k.kind === 'DocumentRef';
      const where = [], params = {};
      if (number != null || code != null) { where.push(`${number != null ? 'Номер' : 'Код'} = &Значение`); params['Значение'] = number != null ? number : code; }
      if (from || to) { where.push('Дата МЕЖДУ &Начало И &Конец'); params['Начало'] = { t: 'date', v: from }; params['Конец'] = { t: 'date', v: to }; }
      if (latest) where.push('НЕ ПометкаУдаления');
      const r = await request({ op: 'query', text: `ВЫБРАТЬ ПЕРВЫЕ ${limit} Ссылка ИЗ ${k.table}.${k.name}${where.length ? ' ГДЕ ' + where.join(' И ') : ''}${isDoc ? ' УПОРЯДОЧИТЬ ПО Дата УБЫВ' : ''}`, params });
      return r.rows.map((row) => row[0]);
    },
    // The document's NumberPeriodicity from the base's metadata; null when the server cannot tell (an older one).
    async periodicity(name) {
      try { return (await request({ op: 'numbering', name })).periodicity || null; } catch (e) { return null; }
    },
    async readObjects(refs, rows) {
      const k = dbRefKind(refs[0].type);
      const r = await request({ op: 'query', text: `ВЫБРАТЬ * ИЗ ${k.table}.${k.name} ГДЕ Ссылка В (&Ссылки)`, params: { 'Ссылки': refs }, rows: 0, nested: rows });
      const at = r.columns.findIndex((c) => c.toLowerCase() === 'ссылка');
      return r.rows.map((row) => ({ ref: row[at], fields: Object.fromEntries(r.columns.map((c, i) => [c, row[i]])) }));
    },
    async predefined(refs) {
      const k = dbRefKind(refs[0].type);
      const r = await request({ op: 'query', text: `ВЫБРАТЬ Ссылка, ИмяПредопределенныхДанных ИЗ ${k.table}.${k.name} ГДЕ Предопределенный И Ссылка В (&Ссылки)`, params: { 'Ссылки': refs } });
      return r.rows;
    },
    async constant(name) {
      const r = await request({ op: 'query', text: `ВЫБРАТЬ Значение ИЗ Константа.${name}` });
      return r.rows.length ? { value: r.rows[0][0] } : null;
    },
    async session(name) { return (await request({ op: 'session', name })).value; },
    async fo(name) { return (await request({ op: 'fo', name })).value; },
    async call({ module, method, args, rows }) { return (await request({ op: 'call', module, method, args, nested: rows })).value; },
    async newObject({ kind, name, rows }) {
      const r = await request({ op: 'newObject', kind, name, nested: rows });
      return Object.fromEntries(r.columns.map((c, i) => [c, r.rows[0][i]]));
    },
  };
}

// A new object of the form as 1C fills it before the form opens (newObject:
// the fill values and ОбработкаЗаполнения run in the base, rolled back): its
// fields by column, or null when the base cannot make it.
async function dbNewObject(source, form, rows, notes) {
  const [kind, name, , formName] = form.split('.');
  let serverKind = DB_NEW_KIND[DB_OWNER_REF[kind.toLowerCase()]];
  if (!serverKind) return null;
  if (serverKind === 'Catalog' && /^(ФормаГруппы|FolderForm)$/i.test(formName || '')) serverKind = 'CatalogFolder';
  try {
    if (!source.newObject) throw new Error('источник не создаёт объекты');
    return await source.newObject({ kind: serverKind, name, rows });
  } catch (e) {
    notes.push(`новый объект не заполнен базой (${e.message}): заполнение считает анализ`);
    return null;
  }
}

// Names of predefined items among the references, so that the set names them
// as ПредопределенноеЗначение and the code's comparisons see them.
async function dbResolvePredefined(source, refs, namer, notes) {
  const byTable = new Map();
  for (const v of refs) {
    const k = dbRefKind(v.type);
    if (!k || !k.predefined || namer.names.has(dbRefKey(v))) continue;
    if (!byTable.has(v.type)) byTable.set(v.type, new Map());
    byTable.get(v.type).set(v.x, v);
  }
  for (const [type, map] of byTable) {
    const k = dbRefKind(type);
    try {
      for (const [ref, name] of await source.predefined([...map.values()])) if (name) namer.setPredefined(ref, name);
    } catch (e) { notes.push(`${k.table}.${k.name}: предопределённые не прочитаны (${e.message})`); }
  }
}

function dbGroupByType(refs) {
  const m = new Map();
  for (const v of refs) { if (!m.has(v.type)) m.set(v.type, new Map()); m.get(v.type).set(v.x, v); }
  return [...m.values()].map((x) => [...x.values()]);
}

// The analysis with a set -> what the code read that the set does not give.
async function dbWanted(analyze, set, done) {
  const report = await analyze(set);
  const out = { constants: [], session: [], options: [] };
  for (const p of report.externalReads || []) {
    const m = /^(Константы|ПараметрыСеанса)\.(.+)$/.exec(p);
    if (!m || done.has(p.toLowerCase())) continue;
    (m[1] === 'Константы' ? out.constants : out.session).push(m[2]);
  }
  for (const name of report.optionReads || []) if (!done.has('фо:' + name.toLowerCase())) out.options.push(name);
  out.calls = (report.baseCalls || []).filter((c) => !done.has('вызов:' + c.key));
  return out;
}

// The data set's name of a value (Справочники.X.Y) -> what db-com-server takes:
// a reference the base gave, else a predefined value or an enum value by name.
const DB_SINGULAR = { 'справочники': 'Справочник', 'документы': 'Документ', 'перечисления': 'Перечисление', 'планывидовхарактеристик': 'ПланВидовХарактеристик',
  'планысчетов': 'ПланСчетов', 'планывидоврасчета': 'ПланВидовРасчета', 'планыобмена': 'ПланОбмена', 'бизнеспроцессы': 'БизнесПроцесс', 'задачи': 'Задача' };
function dbCallArg(v, byName) {
  if (!v || typeof v !== 'object' || v.t !== 'md') return v;
  const known = byName.get(v.text.toLowerCase());
  if (known) return known;
  const parts = v.text.split('.');
  if (parts.length !== 3) throw new Error('значение не передаётся в базу: ' + v.text);
  return { t: 'pre', text: (DB_SINGULAR[parts[0].toLowerCase()] || parts[0]) + '.' + parts[1] + '.' + parts[2] };
}

// The data set for a form from the base. `source` reads it (dbComSource, dbPgSource);
// `request(op)` alone is a COM connection's: answers db-com-server requests.
// `analyze(set)` gives the analysis report of the form with a set (sync or a promise).
// Without number, uuid and latest the form shows a new object: with `fill` the
// base fills it, and the set says so (filledByBase).
export async function collectFormData({ analyze, form, request, source = dbComSource(request), number, uuid, latest, fill = true, evaluate = true, depth = 1, rows = 100, log = () => {}, maxRounds = 6 }) {
  const namer = new DbRefNamer();
  const raw = { data: {}, options: {}, display: {}, evals: {} };
  const deadModules = new Set(); // modules the connection does not see
  const objects = new Map(); // dbRefKey -> { ref, fields }
  const notes = [];
  const done = new Set();

  // The object the form shows.
  const own = await dbFindObject(source, form, { number, uuid, latest });
  let ownFields = null;
  if (own) {
    const [row] = await source.readObjects([own], rows);
    if (!row) throw new Error('объект не найден: ' + own.x);
    ownFields = row.fields;
    for (const [c, v] of Object.entries(ownFields)) {
      if (DB_SKIP_COLUMNS.has(c.toLowerCase())) continue;
      raw.data['Объект.' + c] = v;
    }
    log(`объект: ${own.p || ownFields['Ссылка'] && ownFields['Ссылка'].p || own.x}`);
  }
  // A new object as the base fills it: the analysis does not run its own filling.
  let filledByBase = false;
  if (!own && fill) {
    const fields = await dbNewObject(source, form, rows, notes);
    if (fields) {
      filledByBase = true;
      for (const [c, v] of Object.entries(fields)) if (!DB_SKIP_COLUMNS.has(c.toLowerCase())) raw.data['Объект.' + c] = v;
      log('новый объект заполнен базой');
    }
  }

  // Objects referenced from the data (with the rows of the object's tables:
  // their columns show Номенклатура.Код), level by level.
  const fetchObjects = async (values, withTables) => {
    let refs = [];
    for (const v of values) dbRefsOf(v, refs, withTables);
    for (let d = 1; d <= depth && refs.length; d++) {
      refs = refs.filter((v) => !objects.has(dbRefKey(v)));
      const next = [];
      for (const group of dbGroupByType(refs)) {
        const k = dbRefKind(group[0].type);
        try {
          for (const row of await source.readObjects(group, 1)) {
            objects.set(dbRefKey(row.ref), row);
            if (d < depth) for (const v of Object.values(row.fields)) dbRefsOf(v, next, false);
          }
        } catch (e) { notes.push(`${k.table}.${k.name}: объекты не прочитаны (${e.message})`); }
        for (const v of group) if (!objects.has(dbRefKey(v))) objects.set(dbRefKey(v), null);
      }
      refs = next;
    }
  };
  await fetchObjects(Object.values(raw.data), true);

  const build = () => {
    const set = { data: {}, options: {}, objects: {}, display: {} };
    for (const [k, v] of Object.entries(raw.data)) { const x = dbSetValue(v, namer); if (x !== undefined) set.data[k] = x; const t = k.startsWith('Объект.') ? dbDisplayText(v) : undefined; if (t) set.display[k] = t; }
    if (own) set.data['Объект.Ссылка'] = '<заполнено>';
    else if (filledByBase) { set.data['Объект.Ссылка'] = '<пусто>'; set.filledByBase = true; }
    for (const [k, v] of Object.entries(raw.options)) { const x = dbSetValue(v, namer); if (x !== undefined) set.options[k] = x; }
    for (const [k, v] of Object.entries(raw.evals)) { const x = dbSetValue(v, namer); if (x !== undefined) (set.evals ||= {})[k] = x; }
    for (const o of objects.values()) {
      if (!o) continue;
      const attrs = {};
      for (const [c, v] of Object.entries(o.fields)) {
        if (DB_SKIP_COLUMNS.has(c.toLowerCase()) || (v && v.t === 'table')) continue;
        const x = dbSetValue(v, namer);
        if (x !== undefined) attrs[c] = x;
      }
      set.objects[namer.name(o.ref)] = attrs;
    }
    for (const k of Object.keys(set)) if (typeof set[k] === 'object' && !Object.keys(set[k]).length) delete set[k];
    return set;
  };

  // What the code reads outside the object, until the list stops growing.
  for (let round = 1; round <= maxRounds; round++) {
    const allRefs = [];
    for (const v of Object.values(raw.data)) dbRefsOf(v, allRefs, true);
    for (const o of objects.values()) if (o) for (const v of Object.values(o.fields)) dbRefsOf(v, allRefs, false);
    await dbResolvePredefined(source, allRefs, namer, notes);
    const w = await dbWanted(analyze, build(), done);
    if (!evaluate) w.calls = [];
    // A source without a session or calls (PostgreSQL without 1C): the analysis keeps them unknown.
    if (!source.call && w.calls.length) {
      notes.push(`функции базы без 1С не вычисляются: ${w.calls.map((c) => c.module + '.' + c.method).join(', ')}`);
      for (const c of w.calls) done.add('вызов:' + c.key);
      w.calls = [];
    }
    if (!source.session && w.session.length) {
      notes.push(`параметры сеанса без 1С не читаются: ${w.session.join(', ')}`);
      for (const name of w.session) done.add(('ПараметрыСеанса.' + name).toLowerCase());
      w.session = [];
    }
    const count = w.constants.length + w.session.length + w.options.length + w.calls.length;
    log(`проход ${round}: констант ${w.constants.length}, параметров сеанса ${w.session.length}, ФО ${w.options.length}, вызовов ${w.calls.length}`);
    if (!count) break;
    const fresh = [];
    for (const name of w.constants) {
      done.add(('Константы.' + name).toLowerCase());
      try {
        const r = await source.constant(name);
        if (r) { raw.data['Константы.' + name] = r.value; fresh.push(r.value); }
      } catch (e) { notes.push(`Константы.${name}: ${e.message}`); }
    }
    for (const name of w.session) {
      done.add(('ПараметрыСеанса.' + name).toLowerCase());
      try { const v = await source.session(name); raw.data['ПараметрыСеанса.' + name] = v; fresh.push(v); }
      catch (e) { notes.push(`ПараметрыСеанса.${name}: ${e.message}`); }
    }
    for (const name of w.options) {
      done.add('фо:' + name.toLowerCase());
      try { raw.options[name] = await source.fo(name); }
      catch (e) { notes.push(`ФО ${name}: ${e.message}`); }
    }
    // Functions the analysis could not compute: the base runs them (rolled back).
    if (w.calls.length) {
      const byName = new Map([...namer.names].map(([key, name]) => { const [type, x] = key.split('|'); return [name.toLowerCase(), { t: 'ref', type, x }]; }));
      for (const c of w.calls) {
        done.add('вызов:' + c.key);
        if (deadModules.has(c.module)) continue;
        try {
          const v = await source.call({ module: c.module, method: c.method, args: c.args.map((a) => dbCallArg(a, byName)), rows });
          raw.evals[c.key] = v;
          fresh.push(v);
        } catch (e) {
          if (/^module:/.test(e.message)) { deadModules.add(c.module); notes.push(`${c.module}: модуль недоступен во внешнем соединении`); }
          else notes.push(`${c.key}: ${e.message}`);
        }
      }
    }
    await fetchObjects(fresh, false);
  }
  return { set: build(), notes, object: own };
}

// The set added to the form's mocks file; the other sets stay as they are.
