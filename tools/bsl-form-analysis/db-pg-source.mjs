// The form data panel's set read straight from the infobase's PostgreSQL
// database, without 1C: a source for collectFormData (see dbComSource) over
// web/pg-direct/pg-direct-server.mjs (its find, objects, present and constant
// requests). What the database does not hold comes from the configuration's
// dump (dbDumpMeta): presentations of documents, names of predefined items,
// synonyms of enum values, the documents' numbering periods, where functional
// options are stored. Session parameters, functions of the base and the
// filling of a new object need 1C: the analysis keeps them unknown.
// No Node or DOM here: the CLI (db-data.mjs --pg) and the viewers run it.
import { dbRefKind } from './db-collect.mjs';

const DB_PG_DIR = { CatalogRef: 'Catalogs', DocumentRef: 'Documents', EnumRef: 'Enums', ChartOfCharacteristicTypesRef: 'ChartsOfCharacteristicTypes',
  ChartOfAccountsRef: 'ChartsOfAccounts', ChartOfCalculationTypesRef: 'ChartsOfCalculationTypes', ExchangePlanRef: 'ExchangePlans',
  BusinessProcessRef: 'BusinessProcesses', TaskRef: 'Tasks' };
// The server's reference types (СправочникСсылка.X) -> XML ones (CatalogRef.X).
const DB_PG_XML = { 'справочникссылка': 'CatalogRef', 'документссылка': 'DocumentRef', 'перечислениессылка': 'EnumRef',
  'планвидовхарактеристикссылка': 'ChartOfCharacteristicTypesRef', 'плансчетовссылка': 'ChartOfAccountsRef', 'планвидоврасчетассылка': 'ChartOfCalculationTypesRef',
  'планобменассылка': 'ExchangePlanRef', 'бизнеспроцессссылка': 'BusinessProcessRef', 'задачассылка': 'TaskRef' };
const DB_PG_ZERO = '00000000-0000-0000-0000-000000000000';

function dbPgType(type) {
  const at = String(type).indexOf('.');
  const kind = String(type).slice(0, at);
  return (DB_PG_XML[kind.toLowerCase()] || kind) + String(type).slice(at);
}

// A wire value of the server (dynamic-debug's) -> a value as db-com-server gives it.
function dbPgValue(w) {
  if (!w) return null;
  switch (w.k) {
    case 'str': case 'bool': return w.v;
    case 'num': return Number(w.v);
    case 'date': { const v = w.v; return { t: 'date', v: `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}T${v.slice(8, 10)}:${v.slice(10, 12)}:${v.slice(12, 14)}` }; }
    case 'ref': return { t: 'ref', type: dbPgType(w.type), x: w.xml, p: '' };
    default: return null;
  }
}

// 20250923000000 -> 23.09.2025 0:00:00, as 1C presents a document's date.
function dbPgShowDate(v) {
  const s = String(v || '');
  return s.length < 14 ? '' : `${s.slice(6, 8)}.${s.slice(4, 6)}.${s.slice(0, 4)} ${Number(s.slice(8, 10))}:${s.slice(10, 12)}:${s.slice(12, 14)}`;
}

function dbPgRefs(v, out) {
  if (!v || typeof v !== 'object') return out;
  if (Array.isArray(v)) { for (const x of v) dbPgRefs(x, out); return out; }
  if (v.t === 'ref') out.push(v);
  else if (v.t === 'table') for (const r of v.rows) for (const x of r) dbPgRefs(x, out);
  return out;
}

// `request(op)` answers pg-direct-server requests; `meta` is dbDumpMeta's (or null:
// numbers then are found without their period, presentations of documents use the object's name).
export function dbPgSource({ request, meta = null }) {
  const shown = new Map(); // type|x -> presentation
  const predefinedId = new Map(); // type|x -> the predefined item's id, '' for an ordinary one
  const key = (v) => v.type + '|' + v.x;

  async function presentationOf(type, item) {
    const k = dbRefKind(type);
    const dir = DB_PG_DIR[k.kind];
    if (k.kind === 'DocumentRef' || k.kind === 'BusinessProcessRef' || k.kind === 'TaskRef') {
      const title = (meta && await meta.presentation(dir, k.name)) || k.name;
      return `${title} ${item.number || ''} от ${dbPgShowDate(item.date)}`;
    }
    if (k.kind === 'ChartOfAccountsRef') return item.code || item.description || '';
    return item.description || item.code || '';
  }

  // Presentations of the references in values (table rows too), read once each.
  async function present(values) {
    const refs = dbPgRefs(values, []).filter((v) => dbRefKind(v.type));
    const missing = new Map();
    for (const v of refs) {
      if (shown.has(key(v))) continue;
      const k = dbRefKind(v.type);
      if (!v.x || v.x === DB_PG_ZERO) shown.set(key(v), '');
      else if (k.kind === 'EnumRef') shown.set(key(v), (meta && await meta.enumValue(k.name, v.x)) || v.x);
      else missing.set(key(v), v);
    }
    if (missing.size) {
      const r = await request({ op: 'present', refs: [...missing.values()].map((v) => ({ type: v.type, xml: v.x })) });
      for (const item of r.items || []) {
        const k = item.type + '|' + item.xml;
        shown.set(k, await presentationOf(item.type, item));
        predefinedId.set(k, item.predefined || '');
      }
      // A reference to a deleted object: as 1C presents it.
      for (const [k, v] of missing) if (!shown.has(k)) { shown.set(k, `<Объект не найден> (${v.x})`); predefinedId.set(k, ''); }
    }
    for (const v of refs) v.p = shown.get(key(v)) || '';
  }

  const source = {
    kind: 'pg',
    async find(q) {
      const r = await request({ op: 'find', ...q });
      const refs = (r.refs || []).map((x) => ({ t: 'ref', type: q.type, x, p: '' }));
      await present(refs);
      return refs;
    },
    async periodicity(name) { return meta ? meta.periodicity(name) : null; },
    async readObjects(refs, rows) {
      const type = refs[0].type;
      const r = await request({ op: 'objects', type, xmls: refs.map((v) => v.x), rows });
      // The data separators 1C does not give to a query.
      const hidden = meta ? await meta.separators() : new Set();
      const out = (r.objects || []).map((o) => {
        const fields = {};
        const ref = o.fields['Ссылка'] && o.fields['Ссылка'].k === 'ref' ? dbPgValue(o.fields['Ссылка']) : { t: 'ref', type, x: o.xml, p: '' };
        ref.type = type;
        for (const [name, w] of Object.entries(o.fields)) if (!hidden.has(name.toLowerCase())) fields[name] = name === 'Ссылка' ? ref : dbPgValue(w);
        fields['Ссылка'] = ref;
        // Rows of a tabular section as ВЫБРАТЬ * gives them: Ссылка (the owner) first.
        for (const [name, t] of Object.entries(o.tables || {})) {
          const keep = t.columns.map((c) => !hidden.has(c.toLowerCase()));
          fields[name] = { t: 'table', columns: ['Ссылка', ...t.columns.filter((c, i) => keep[i])],
            rows: t.rows.map((row) => [{ ...ref }, ...row.filter((x, i) => keep[i]).map(dbPgValue)]) };
          if (t.more) fields[name].more = true;
        }
        return { ref, fields };
      });
      await present(out.map((o) => Object.values(o.fields)));
      return out;
    },
    async predefined(refs) {
      await present(refs);
      const k = dbRefKind(refs[0].type);
      const out = [];
      for (const v of refs) {
        const id = predefinedId.get(key(v));
        const name = id && meta ? await meta.predefinedName(DB_PG_DIR[k.kind], k.name, id) : null;
        if (name) out.push([v, name]);
      }
      return out;
    },
    async constant(name) {
      const r = await request({ op: 'constant', name });
      if (!r.found) return null;
      const value = dbPgValue(r.value);
      await present([value]);
      return { value };
    },
    // A functional option stored in a constant: the constant's value.
    async fo(name) {
      const where = meta ? await meta.optionLocation(name) : null;
      const m = /^(?:Constant|Константа)\.([^.]+)$/i.exec(where || '');
      if (!m) throw new Error(where ? `хранится в ${where}: без 1С не читается` : 'место хранения неизвестно');
      const c = await source.constant(m[1]);
      if (!c) throw new Error(`константа ${m[1]} не прочитана`);
      return c.value;
    },
  };
  return source;
}

// ---- the configuration's dump -------------------------------------------

const DB_XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const dbXmlText = (s) => String(s).replace(/&(amp|lt|gt|quot|apos);/g, (m, e) => DB_XML_ENTITIES[e]);

// The Russian (else the first) text of a localized tag's first occurrence.
function dbLocalized(xml, tag) {
  const m = new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>').exec(xml || '');
  if (!m) return '';
  const items = [...m[1].matchAll(/<v8:lang>([^<]*)<\/v8:lang>\s*<v8:content>([^<]*)<\/v8:content>/g)];
  const item = items.find((i) => i[1] === 'ru') || items[0];
  return item ? dbXmlText(item[2]).trim() : '';
}

// What the database does not hold, from the dump's XML: `readText(rel)` gives a
// file under the configuration's root ("Documents/X.xml") or null; sync or a promise.
export function dbDumpMeta(readText) {
  const files = new Map();
  const read = (rel) => {
    if (!files.has(rel)) files.set(rel, Promise.resolve().then(() => readText(rel)).then((t) => t || '', () => ''));
    return files.get(rel);
  };
  const predefined = new Map();
  let separators = null;
  return {
    // Names (lower case) of the common attributes that separate data.
    separators() {
      return separators ||= (async () => {
        const out = new Set();
        for (const m of (await read('Configuration.xml')).matchAll(/<CommonAttribute>([^<]+)<\/CommonAttribute>/g)) {
          if (/<DataSeparation>Separate<\/DataSeparation>/.test(await read('CommonAttributes/' + m[1] + '.xml'))) out.add(m[1].toLowerCase());
        }
        return out;
      })();
    },
    // Year, Quarter, Month, Day, Nonperiodical; null without the descriptor.
    async periodicity(name) {
      const m = /<NumberPeriodicity>(\w+)<\/NumberPeriodicity>/.exec(await read('Documents/' + name + '.xml'));
      return m ? m[1] : null;
    },
    // The object's presentation (ObjectPresentation, else Synonym), as a document's presentation starts.
    async presentation(dir, name) {
      const xml = await read(dir + '/' + name + '.xml');
      return dbLocalized(xml, 'ObjectPresentation') || dbLocalized(xml, 'Synonym');
    },
    async enumValue(name, value) {
      const xml = await read('Enums/' + name + '.xml');
      for (const m of xml.matchAll(/<EnumValue\b[^>]*>([\s\S]*?)<\/EnumValue>/g)) {
        const n = /<Name>([^<]*)<\/Name>/.exec(m[1]);
        if (n && n[1] === value) return dbLocalized(m[1], 'Synonym') || value;
      }
      return '';
    },
    // The name of a predefined item by its id (Ext/Predefined.xml).
    async predefinedName(dir, name, id) {
      const k = dir + '/' + name;
      if (!predefined.has(k)) {
        const xml = await read(dir + '/' + name + '/Ext/Predefined.xml');
        predefined.set(k, new Map([...xml.matchAll(/<Item\s+id="([^"]+)">\s*<Name>([^<]+)<\/Name>/g)].map((m) => [m[1].toLowerCase(), m[2]])));
      }
      return predefined.get(k).get(String(id).toLowerCase()) || null;
    },
    // Where a functional option is stored: "Constant.X", "Catalog.X.Attribute.Y"…; null when it is not known.
    async optionLocation(name) {
      const m = /<Location>([^<]+)<\/Location>/.exec(await read('FunctionalOptions/' + name + '.xml'));
      return m ? m[1].trim() : null;
    },
  };
}
