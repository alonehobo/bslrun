// Rows made up for the tables a query reads when the caller gave none
// (check_code run without mocks.tables): the simplest values, not real ones —
// a number is the row's number, a string «Поле 1», a date today's, a Булево
// Ложь (Проведен, Активность — Истина), a reference Справочник.Х.Ген1; the
// same on each run of a day. Types come from the configuration's metadata
// (Ссылка, Дата, an attribute's declared type), else from the query: a field
// compared with a parameter takes the parameter's value (so the filter finds
// the rows); compared with ЗНАЧЕНИЕ(…) — that value;
// summed or computed with — a number; else its name (Дата, Сумма, Проведен…).
// References of one type come from one pool, the referenced table's Ссылка
// holds the same ones: Т.Контрагент.Наименование finds its row.
import { canonRef } from './mocks.mjs';

// Numbers of more digits than a double holds are BigInt.
const hintText = (x) => JSON.stringify(x, (k, v) => (typeof v === 'bigint' ? v + 'n' : v));

const GEN_REF_KIND = { catalogref: 'Справочник', documentref: 'Документ', enumref: 'Перечисление', chartofcharacteristictypesref: 'ПланВидовХарактеристик',
  chartofaccountsref: 'ПланСчетов', chartofcalculationtypesref: 'ПланВидовРасчета', exchangeplanref: 'ПланОбмена', businessprocessref: 'БизнесПроцесс', taskref: 'Задача' };

const genPad = (x, w = 2) => String(x).padStart(w, '0');
function genDate(ms) {
  const t = new Date(ms);
  return { k: 'date', v: genPad(t.getUTCFullYear(), 4) + genPad(t.getUTCMonth() + 1) + genPad(t.getUTCDate()) + genPad(t.getUTCHours()) + genPad(t.getUTCMinutes()) + genPad(t.getUTCSeconds()) };
}

// The kind of a declared type: num, str, date, bool, or a reference type spelled as the query does (Справочник.Х).
function genKindOf(types) {
  for (const t of types || []) {
    const s = String(t);
    if (/^xs:decimal$/i.test(s)) return { kind: 'num' };
    if (/^xs:string$/i.test(s)) return { kind: 'str' };
    if (/^xs:dateTime$/i.test(s)) return { kind: 'date' };
    if (/^xs:boolean$/i.test(s)) return { kind: 'bool' };
    const m = /^(?:cfg:)?(\w+Ref)\.(.+)$/i.exec(s);
    if (m && GEN_REF_KIND[m[1].toLowerCase()]) return { kind: 'ref', type: GEN_REF_KIND[m[1].toLowerCase()] + '.' + m[2] };
  }
  return null;
}

export class TableGenerator {
  // options: { rows (per table, 1 by default), today (Date) }; meta(tableName) -> [{ name, types }] | null
  // (the configuration's attributes).
  constructor({ rows = 1, today = new Date() } = {}, meta = () => null) {
    this.rows = Math.max(1, Math.min(50, rows | 0 || 1));
    // The current date, at the start of its day: a made-up date.
    this.today = genDate(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
    this.meta = meta;
    this.tables = new Map();   // canonical name -> { name, columns, rows, generated: true }
    this.hints = new Map();    // canonical table|field -> { values: [value], kind }
    this.pools = new Map();    // canonical reference type -> [mdenum]
    this.attrs = new Map();    // reference|field -> value
  }

  // What the package says of its fields: the parameters and the values they are compared with.
  prepare(ast, param) {
    const walkSelect = (q) => {
      if (!q || q.type !== 'Select') return;
      const aliases = new Map();
      const sources = [];
      const addSource = (src, alias) => {
        if (src.type === 'Table') {
          const parts = String(src.name).split('.');
          const a = String(alias || (parts.length > 2 ? parts[1] + parts[2] : parts[parts.length - 1])).toLowerCase();
          aliases.set(a, src.name); sources.push(src.name);
        } else if (src.type === 'Subquery') walkSelect(src.query);
      };
      for (const c of q.from || []) { addSource(c.source, c.alias); for (const j of c.joins || []) addSource(j.source, j.alias); }
      const fieldOf = (e) => {
        if (!e) return null;
        if (e.type === 'CompoundIdentifier') {
          const head = e.parts[0].toLowerCase();
          if (aliases.has(head) && e.parts.length === 2) return [aliases.get(head), e.parts[1]];
          if (!aliases.has(head) && e.parts.length === 1 && sources.length === 1) return [sources[0], e.parts[0]];
          return null;
        }
        if (e.type === 'Identifier' && sources.length === 1 && e.name !== '*') return [sources[0], e.name];
        return null;
      };
      const valueOf = (e) => {
        if (!e) return [];
        if (e.type === 'Parameter') {
          const v = param(e.name);
          if (!v) return [];
          return v.k === 'array' ? v.items.filter((x) => x && x.k !== 'struct') : [v];
        }
        if (e.type === 'FunctionCall' && /^(ЗНАЧЕНИЕ|VALUE)$/i.test(e.name) && e.args[0] && e.args[0].type === 'CompoundIdentifier') return [{ k: 'mdenum', text: e.args[0].parts.join('.') }];
        if (e.type === 'Literal' && e.valueType !== 'null') return [e.valueType === 'number' ? { k: 'num', v: e.value } : e.valueType === 'string' ? { k: 'str', v: e.value } : e.valueType === 'boolean' ? { k: 'bool', v: e.value } : null].filter(Boolean);
        return [];
      };
      const hint = (f, values, kind) => {
        if (!f) return;
        const key = canonRef(f[0]) + '|' + f[1].toLowerCase();
        const h = this.hints.get(key) || { values: [], kind: null };
        for (const v of values) if (v && !h.values.some((x) => hintText(x) === hintText(v))) h.values.push(v);
        if (kind && !h.kind) h.kind = kind;
        this.hints.set(key, h);
      };
      const walk = (e) => {
        if (!e || typeof e !== 'object') return;
        if (Array.isArray(e)) { e.forEach(walk); return; }
        if (e.type === 'Select') { walkSelect(e); return; }
        if (e.type === 'BinaryOp' && ['=', '<>', '<', '>', '<=', '>='].includes(e.operator)) { hint(fieldOf(e.left), valueOf(e.right)); hint(fieldOf(e.right), valueOf(e.left)); }
        if (e.type === 'BinaryOp' && ['+', '-', '*', '/'].includes(e.operator)) { hint(fieldOf(e.left), [], 'num'); hint(fieldOf(e.right), [], 'num'); }
        if (e.type === 'Between') hint(fieldOf(e.expression), [...valueOf(e.from), ...valueOf(e.to)]);
        if (e.type === 'In' && Array.isArray(e.values)) hint(fieldOf(e.expression), e.values.flatMap(valueOf));
        if (e.type === 'Like') hint(fieldOf(e.expression), [], 'str');
        if (e.type === 'Aggregate' && (e.aggregateType === 'Sum' || e.aggregateType === 'Avg')) hint(fieldOf(e.expression), [], 'num');
        for (const [k, v] of Object.entries(e)) if (k !== 'type') walk(v);
      };
      walk([q.fields, q.where, q.having, q.groupBy, q.orderBy, (q.from || []).flatMap((c) => (c.joins || []).map((j) => j.on))]);
      for (const u of q.unions || []) walkSelect(u.statement);
    };
    for (const q of ast.queries) walkSelect(q);
  }

  // A table made up: rows with Ссылка (of an object table) and the fields asked later added as columns.
  table(name) {
    const key = canonRef(String(name).replace(/\s+/g, ''));
    if (this.tables.has(key)) return this.tables.get(key);
    const parts = String(name).split('.');
    const objectTable = parts.length === 2 && !/^(регистр|register|константа|constant)/i.test(parts[0]);
    const pool = objectTable ? this.pool(name) : null;
    const count = Math.max(this.rows, pool ? pool.length : 0);
    const t = { name, columns: [], rows: Array.from({ length: count }, () => new Map()), generated: true };
    this.tables.set(key, t);
    if (objectTable) { t.columns.push('Ссылка'); t.rows.forEach((r, i) => r.set('ссылка', pool[i] || { k: 'mdenum', text: name + '.Ген' + (i + 1) })); }
    // The configuration's attributes, when it is known: ВЫБРАТЬ * sees them all.
    for (const a of this.meta(name) || []) if (!a.total) this.addColumn(t, a.name);
    return t;
  }

  // A column of a made-up table: its values in every row.
  addColumn(t, field) {
    const lf = field.toLowerCase();
    if (t.columns.some((c) => c.toLowerCase() === lf)) return;
    t.columns.push(field);
    const make = this.maker(t.name, field);
    t.rows.forEach((r, i) => r.set(lf, make(i)));
  }

  // An attribute of a reference no table holds: made up once, the same on each read.
  attribute(ref, field) {
    const key = canonRef(ref.text) + '|' + field.toLowerCase();
    if (!this.attrs.has(key)) {
      const type = ref.text.split('.').slice(0, 2).join('.');
      // The referenced object's table, made up when it is not yet: the reference is one of its rows.
      const own = this.tables.get(canonRef(type)) || (type.split('.').length === 2 ? this.table(type) : null);
      const row = own && own.rows.find((r) => r.get('ссылка') && canonRef(r.get('ссылка').text) === canonRef(ref.text));
      if (own && row) { this.addColumn(own, field); this.attrs.set(key, row.get(field.toLowerCase())); }
      else this.attrs.set(key, this.maker(type, field, ref.text)(0));
    }
    return this.attrs.get(key);
  }

  // The references of a type: the ones the query compares with first, then made-up ones.
  pool(type) {
    const key = canonRef(type);
    if (!this.pools.has(key)) {
      const given = [];
      for (const [k, h] of this.hints) for (const v of h.values) if (v.k === 'mdenum' && canonRef(v.text).startsWith(key + '.') && !k.startsWith(key + '|ссылка') && !given.some((x) => canonRef(x.text) === canonRef(v.text))) given.push(v);
      const own = this.hints.get(key + '|ссылка');
      for (const v of own ? own.values : []) if (v.k === 'mdenum' && !given.some((x) => canonRef(x.text) === canonRef(v.text))) given.push(v);
      const made = Array.from({ length: this.rows }, (_, i) => ({ k: 'mdenum', text: type + '.Ген' + (i + 1) }));
      this.pools.set(key, [...given, ...made]);
    }
    return this.pools.get(key);
  }

  // The values of a field: (row index) -> value.
  maker(tableName, field, salt = '') {
    const lf = field.toLowerCase();
    const hint = this.hints.get(canonRef(tableName) + '|' + lf) || { values: [], kind: null };
    const declared = (this.meta(tableName) || []).find((a) => a.name.toLowerCase() === lf);
    let kind = declared ? genKindOf(declared.types) : null;
    if (/^(типзначения|valuetype)$/i.test(field) && /^(планвидовхарактеристик|chartofcharacteristictypes)\./i.test(tableName)) return () => ({ k: 'unknown', text: tableName + '.' + field });
    // A storage, a description of types, binary data: there is a value, and nothing of it is made up.
    if (!kind && declared && (declared.types || []).some((t) => /(?:^|:)(?:ValueStorage|TypeDescription|base64Binary|UUID|Type)$/i.test(String(t)))) return () => ({ k: 'unknown', text: tableName + '.' + field });
    if (!kind && hint.values.length) {
      const v = hint.values[0];
      kind = v.k === 'mdenum' ? { kind: 'ref', type: v.text.split('.').slice(0, 2).join('.') } : { kind: v.k };
    }
    if (!kind && hint.kind) kind = { kind: hint.kind };
    if (!kind && /^(родитель|parent)$/i.test(field)) kind = { kind: 'ref', type: tableName };
    if (!kind) kind = /^(дата|период|date|period)$/i.test(field) || /дата/i.test(field) ? { kind: 'date' }
      : /^(сумма|количество|цена|остаток|оборот|ставка|процент)/i.test(field) || /(сумма|количество|остаток)$/i.test(field) ? { kind: 'num' }
      : /^(проведен|пометкаудаления|posted|deletionmark|активность|предопределенный|этогруппа|isfolder)$/i.test(field) || /^(Это|Не|Is)(?=\p{Lu})/u.test(field) ? { kind: 'bool' }
      : { kind: 'str' };
    // The value the query compares the field with: the filter finds the row.
    const hit = hint.values.find((v) => (kind.kind === 'ref' ? v.k === 'mdenum' : v.k === kind.kind));
    switch (kind.kind) {
      case 'num': return (i) => hit || { k: 'num', v: i + 1 };
      case 'bool': return () => hit || { k: 'bool', v: /^(проведен|posted|активность|active)$/i.test(field) };
      case 'date': return () => hit || this.today;
      // Made-up objects stand at the top of their hierarchy.
      case 'ref': {
        // The parent asked for is at the top itself.
        if (!hit && /^(родитель|parent)$/i.test(field)) return () => ({ k: 'mdenum', text: tableName + '.ПустаяСсылка' });
        if (hit) return () => hit;
        const pool = this.pool(kind.type);
        return (i) => pool[i % pool.length];
      }
      default: return (i) => hit || { k: 'str', v: (salt ? salt.split('.').pop() + ' ' : '') + field + ' ' + (i + 1) };
    }
  }

  // The made-up tables as the data set spells them, for the report: { name: [{ Поле: value }] }.
  report(limit = 20) {
    const json = (v) => (!v || v.k === 'null' || v.k === 'undef' ? null : v.k === 'mdenum' ? v.text
      : v.k === 'date' ? v.v.slice(6, 8) + '.' + v.v.slice(4, 6) + '.' + v.v.slice(0, 4) + (v.v.slice(8) === '000000' ? '' : ' ' + v.v.slice(8, 10) + ':' + v.v.slice(10, 12) + ':' + v.v.slice(12, 14))
      : v.v);
    const out = {};
    for (const t of this.tables.values()) out[t.name] = t.rows.slice(0, limit).map((r) => Object.fromEntries(t.columns.map((c) => [c, json(r.get(c.toLowerCase()))])));
    return out;
  }
}
