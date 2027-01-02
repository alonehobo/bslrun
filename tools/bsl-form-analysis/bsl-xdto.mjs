// ФабрикаXDTO over the packages of the configuration (XDTOPackages/*/Ext/Package.bin): types,
// objects, lists, sequences, checks, XML and JSON. Answers compared with 1C 8.5.4
// (bsl-xdto.1c.json). What a package does not say here (types of the configuration's objects,
// a check not met in 1C) is not known, not guessed.
import { hostRec, hostRaw, hNum, hStr, hOk, hRaw, hSet } from './bsl-host.mjs';
import { xmlNodes, xmlReaderAt, xmlReaderPass, XML_ESC, XML_ESC_ATTR, XML_XS, XML_XSI, XML_CORE } from './bsl-xml.mjs';
import { xmlWriteBlock } from './bsl-markup.mjs';

// ---------- types ----------
const XD_PLATFORM = /^http:\/\/v8\.1c\.ru\/8\.[1-3]\//;
const XD_INT = { long: ['-9223372036854775808', '9223372036854775807'], int: ['-2147483648', '2147483647'], short: ['-32768', '32767'], byte: ['-128', '127'], unsignedLong: ['0', '18446744073709551615'],
  unsignedInt: ['0', '4294967295'], unsignedShort: ['0', '65535'], unsignedByte: ['0', '255'], positiveInteger: ['1'], nonNegativeInteger: ['0'], nonPositiveInteger: [null, '0'], negativeInteger: [null, '-1'] };
const XD_PRIMS = { string: 'string', normalizedString: 'string', token: 'string', anyURI: 'string', NCName: 'string', Name: 'string', ID: 'string', IDREF: 'string', language: 'string', QName: 'string', NMTOKEN: 'string',
  decimal: 'decimal', integer: 'integer', double: 'double', float: 'double', boolean: 'boolean', dateTime: 'dateTime', date: 'date', time: 'time', base64Binary: 'bytes' };
const xdName = (t) => (t.name ? '{' + t.ns + '}' + t.name : '');
const xdFactories = new WeakMap();

// A change not followed leaves the content unknown.
const XD_CHANGES = /^(установить|set|добавить|add|вставить|insert|удалить|delete|очистить|clear|сбросить|unset|установитьзначение|setvalue)$/;
const xdChange = (h, rec, l, f) => { const r = xdTry(f); if (r === null && XD_CHANGES.test(l)) hSet(h, rec, 'data', null); return r; };
class XdUnknown extends Error {}
const xdUnknown = () => { throw new XdUnknown(); };
// What is not known here is null for the interpreter.
const xdTry = (f) => { try { return f(); } catch (e) { if (e instanceof XdUnknown) return null; throw e; } };

function xdBuiltin(factory, name) {
  const t = { ns: XML_XS, name, facets: [], factory };
  if (name === 'anyType') return Object.assign(t, { kind: 'object', own: [], open: true, sequenced: true, ordered: true, mixed: true, any: true });
  t.kind = 'value';
  if (XD_INT[name]) {
    t.prim = 'integer';
    const [min, max] = XD_INT[name];
    if (min) t.facets.push({ kind: 'minInclusive', value: min });
    if (max) t.facets.push({ kind: 'maxInclusive', value: max });
  } else t.prim = Object.hasOwn(XD_PRIMS, name) ? XD_PRIMS[name] : null;
  if (!t.prim && name !== 'anySimpleType') return null;
  t.base = name === 'anySimpleType' ? null : () => factory.type(XML_XS, 'anySimpleType');
  return t;
}

const XD_FACETS = ['length', 'minLength', 'maxLength', 'totalDigits', 'fractionDigits', 'whiteSpace', 'minInclusive', 'maxInclusive', 'minExclusive', 'maxExclusive'];
class XdPackage {
  constructor(factory, text, uri) {
    this.factory = factory;
    this.uri = uri;
    this.nodes = xmlNodes(text.replace(/^\uFEFF/, ''));
    this.built = new Map();
    this.at = new Map();
    this.order = [];
    this.roots = [];
    this.imports = [XML_XS];
    const root = this.nodes.findIndex((n) => n.t === 'start');
    this.qualified = this.attr(root, 'elementFormQualified') !== 'false';
    this.attrQualified = this.attr(root, 'attributeFormQualified') === 'true';
    for (const i of this.kids(root)) {
      const n = this.nodes[i];
      if (n.local === 'import') this.imports.push(this.attr(i, 'namespace'));
      else if (n.local === 'property') this.roots.push(i);
      else { this.order.push(this.attr(i, 'name')); this.at.set(this.attr(i, 'name'), i); }
    }
    this.rootProps = null;
  }
  attr(i, name) { const a = this.nodes[i].attrs.find((x) => x.local === name && !x.name.startsWith('xmlns')); return a ? a.value : null; }
  kids(i) { const out = []; for (let j = i + 1; j < this.nodes[i].end; j++) if (this.nodes[j].t === 'start') { out.push(j); j = this.nodes[j].end; } return out; }
  text(i) { let s = ''; for (let j = i + 1; j < this.nodes[i].end; j++) if (this.nodes[j].t === 'text') s += this.nodes[j].value; return s; }
  named(i, q) {
    const own = /^\{([^}]*)\}(.*)$/.exec(q);
    if (own) return this.factory.type(own[1], own[2]) || xdUnknown();
    const [p, l] = q.includes(':') ? q.split(':') : ['', q];
    const ns = this.nodes[i].map.get(p);
    return (ns == null ? null : this.factory.type(ns, l)) || xdUnknown();
  }
  type(name) {
    if (!this.built.has(name)) this.built.set(name, this.at.has(name) ? this.build(this.at.get(name), name, this.nodes[this.at.get(name)].local === 'objectType') : undefined);
    return this.built.get(name);
  }
  build(i, name, isObject) {
    const flag = (n, d = false) => (this.attr(i, n) == null ? d : this.attr(i, n) === 'true');
    const base = this.attr(i, 'base');
    const t = { ns: this.uri, name: name || '', factory: this.factory, kind: isObject ? 'object' : 'value' };
    if (isObject) {
      t.base = base ? () => this.named(i, base) : () => this.factory.type(XML_XS, 'anyType');
      for (const f of ['open', 'abstract', 'sequenced', 'mixed']) t[f] = flag(f);
      t.ordered = flag('ordered', true);
      t.own = this.kids(i).filter((k) => this.nodes[k].local === 'property').map((k) => Object.assign(this.property(k), { owner: t }));
      return t;
    }
    const items = this.attr(i, 'itemType'), members = this.attr(i, 'memberTypes');
    t.variety = this.attr(i, 'variety') || 'Atomic';
    t.base = base ? () => this.named(i, base) : () => this.factory.type(XML_XS, 'anySimpleType');
    if (items) t.item = () => this.named(i, items);
    if (members) t.members = () => members.trim().split(/\s+/).map((q) => this.named(i, q));
    t.facets = XD_FACETS.filter((f) => this.attr(i, f) != null).map((f) => ({ kind: f, value: this.attr(i, f) }));
    for (const k of this.kids(i)) if (/^(enumeration|pattern)$/.test(this.nodes[k].local)) t.facets.push({ kind: this.nodes[k].local, value: this.text(k) });
    return t;
  }
  property(i) {
    const ref = this.attr(i, 'ref');
    const form = this.attr(i, 'form') || 'Element';
    const p = { form, lower: Number(this.attr(i, 'lowerBound') ?? 1), upper: Number(this.attr(i, 'upperBound') ?? 1), nillable: this.attr(i, 'nillable') === 'true', fixed: this.attr(i, 'fixed') === 'true', def: this.attr(i, 'default'), pkg: this };
    if (ref) {
      const [q, l] = ref.includes(':') ? ref.split(':') : ['', ref];
      const ns = this.nodes[i].map.get(q);
      const target = () => { const pkg = this.factory.package(ns); return (pkg && pkg.root(l)) || xdUnknown(); };
      return Object.assign(p, { name: this.attr(i, 'name') || l, local: l, ns, type: () => target().type(), form: this.attr(i, 'form') || target().form });
    }
    const name = this.attr(i, 'name'), type = this.attr(i, 'type');
    const def = this.kids(i).find((k) => this.nodes[k].local === 'typeDef');
    let built;
    const own = () => (built ||= this.build(def, '', /ObjectType$/.test(this.attr(def, 'type') || 'ValueType')));
    return Object.assign(p, {
      name, local: this.attr(i, 'localName') || name, ns: (form === 'Attribute' ? this.attrQualified : this.qualified) ? this.uri : '',
      type: type ? () => this.named(i, type) : def !== undefined ? own : () => this.factory.type(XML_XS, 'anyType'),
    });
  }
  root(local) { return this.rootList().find((p) => p.local === local); }
  rootList() { return (this.rootProps ||= this.roots.map((i) => Object.assign(this.property(i), { ns: this.uri }))); }
}

// The factory of a configuration's export; one for the source.
class XdFactory {
  constructor(source) {
    this.source = source;
    this.where = new Map();
    this.packages = new Map([[XML_XS, null]]);
    this.xs = new Map();
    for (const owner of ['', ...(source.extensions || [])]) {
      const conf = source.read(owner, 'Configuration.xml') || '';
      for (const m of conf.matchAll(/<XDTOPackage>([^<]+)<\/XDTOPackage>/g)) {
        const ns = /<Namespace>([^<]*)<\/Namespace>/.exec(source.read(owner, 'XDTOPackages/' + m[1] + '.xml') || '');
        if (ns) this.where.set(ns[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'), [owner, 'XDTOPackages/' + m[1] + '/Ext/Package.bin']);
      }
      if (conf) this.known = true;
    }
  }
  package(uri) {
    if (!this.packages.has(uri)) {
      const at = this.where.get(uri), text = at ? this.source.read(...at) : null;
      this.packages.set(uri, text ? new XdPackage(this, text, uri) : null);
    }
    return this.packages.get(uri);
  }
  // A type; undefined — there is none; null — not known here.
  type(ns, name) {
    if (ns === XML_XS || (ns === XML_CORE && name === 'UUID')) {
      const key = ns + name;
      if (!this.xs.has(key)) this.xs.set(key, ns === XML_XS ? xdBuiltin(this, name) : { ns, name, factory: this, kind: 'value', prim: 'uuid', facets: [], base: () => this.type(XML_XS, 'anySimpleType') });
      return this.xs.get(key);
    }
    const pkg = this.package(ns);
    if (pkg) return pkg.type(name);
    return !this.known || XD_PLATFORM.test(ns) || this.where.has(ns) ? null : undefined;
  }
}
const xdFactory = (h) => { const s = h.a.index.source; if (!xdFactories.has(s)) xdFactories.set(s, new XdFactory(s)); return xdFactories.get(s); };

function xdProps(t) {
  if (t.all) return t.all;
  const base = t.any ? [] : xdProps(t.base()).slice();
  for (const p of t.own) { const i = base.findIndex((x) => x.name === p.name); if (i < 0) base.push(p); else base[i] = p; }
  return (t.all = base);
}
const xdIsA = (t, base) => { for (let x = t; x; x = x.base ? x.base() : null) if (x === base) return true; return false; };
const xdPrim = (t) => { let x = t; while (x && !x.prim) { if (x.item || x.members) return x.item ? 'list' : 'union'; x = x.base ? x.base() : null; } return x ? x.prim : null; };

// ---------- values ----------
const xdFail = (h, text) => h.fail(text, h.hostNode);
const XD_FACET_TITLES = { length: 'Length', minLength: 'MinLength', maxLength: 'MaxLength', totalDigits: 'TotalDigits', fractionDigits: 'FractionDigits', minInclusive: 'MinInclusive', maxInclusive: 'MaxInclusive', minExclusive: 'MinExclusive', maxExclusive: 'MaxExclusive' };
const xdDecimal = (a, b) => {
  const parts = (s) => { const m = /^([-+]?)0*(\d*)(?:\.(\d*?)0*)?$/.exec(s); return m ? [m[1] === '-' && (m[2] || m[3]) ? -1 : 1, m[2] || '', m[3] || ''] : xdUnknown(); };
  const [sa, ia, fa] = parts(a), [sb, ib, fb] = parts(b);
  if (sa !== sb) return sa - sb;
  const n = Math.max(fa.length, fb.length), x = BigInt((ia + fa.padEnd(n, '0')) || '0'), y = BigInt((ib + fb.padEnd(n, '0')) || '0');
  return x === y ? 0 : (x < y ? -1 : 1) * sa;
};
function xdPattern(source) {
  if (/\\[icIC]|-\[|\\p\{Is/.test(source)) xdUnknown();
  try { return new RegExp('^(?:' + source.replace(/(^|[^\\])([$^])(?![^[]*\])/g, '$1\\$2') + ')$', 'u'); } catch { /* without u */ }
  try { return new RegExp('^(?:' + source + ')$'); } catch { return xdUnknown(); }
}
// Why the text is no value of the type: '' — it is one; a string — the reason after the first lines.
function xdWrong(lex, t) {
  const prim = xdPrim(t);
  if (prim === 'union') { for (let x = t; x; x = x.base()) if (x.members) return x.members().some((m) => xdWrong(lex, m) === '') ? '' : xdUnknown(); }
  if (prim === 'list') { for (let x = t; x; x = x.base()) if (x.item) return lex.trim().split(/\s+/).filter(Boolean).every((w) => xdWrong(w, x.item()) === '') ? '' : xdUnknown(); }
  if (prim === 'string' && /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/.test(lex)) return ' ';
  if (prim === 'decimal' && !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(lex)) return ' ';
  if (prim === 'double' && !/^([-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?|-?INF|NaN)$/.test(lex)) return ' ';
  if (prim === 'integer' && !/^[-+]?\d+$/.test(lex)) return /^[-+]?(\d+\.\d*|\.\d+)$/.test(lex) ? 'Значение не соответствует образцу' : ' ';
  if (prim === 'boolean' && !/^(true|false|0|1)$/.test(lex)) return ' ';
  if (prim === 'date' && !/^\d{4}-\d\d-\d\d(Z|[-+]\d\d:\d\d)?$/.test(lex)) return /^\d{4}-\d\d-\d\dT/.test(lex) ? xdUnknown() : /\d/.test(lex) ? xdUnknown() : '(Incomplete Date!)';
  if (prim === 'dateTime' && !/^\d{4}-\d\d-\d\d(T\d\d:\d\d:\d\d(\.\d+)?(Z|[-+]\d\d:\d\d)?)?$/.test(lex)) return ' ';
  if (prim === 'time' && !/^\d\d:\d\d:\d\d(\.\d+)?$/.test(lex)) return xdUnknown();
  if (prim === 'uuid' && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(lex)) return xdUnknown();
  if (prim === null) return xdUnknown();
  const digits = () => lex.replace(/^[-+]?0*/, '');
  for (let x = t; x; x = x.base ? x.base() : null) {
    const patterns = x.facets.filter((f) => f.kind === 'pattern');
    if (patterns.length && !patterns.some((f) => xdPattern(f.value).test(lex))) return 'Значение не соответствует образцу';
    for (const f of x.facets) {
      const n = Number(f.value), len = prim === 'string' ? [...lex].length : 0;
      let bad = false;
      switch (f.kind) {
        case 'length': case 'minLength': case 'maxLength': if (prim !== 'string') xdUnknown(); bad = f.kind === 'length' ? len !== n : f.kind === 'minLength' ? len < n : len > n; break;
        case 'fractionDigits': bad = (digits().split('.')[1] || '').replace(/0+$/, '').length > n; break;
        case 'totalDigits': { const [i, d = ''] = digits().split('.'); bad = i.length + d.replace(/0+$/, '').length > n; break; }
        case 'minInclusive': case 'maxInclusive': case 'minExclusive': case 'maxExclusive': {
          const c = prim === 'decimal' || prim === 'integer' ? xdDecimal(lex, f.value) : /^date/.test(prim) ? (lex < f.value ? -1 : lex > f.value ? 1 : 0) : xdUnknown();
          bad = f.kind === 'minInclusive' ? c < 0 : f.kind === 'maxInclusive' ? c > 0 : f.kind === 'minExclusive' ? c <= 0 : c >= 0;
          break;
        }
        default:
      }
      if (bad) return 'Несоответствие фасету ' + XD_FACET_TITLES[f.kind] + " = '" + f.value + "'";
    }
    const list = x.facets.filter((f) => f.kind === 'enumeration');
    if (list.length && !list.some((f) => f.value === lex)) return 'Значение не соответствует значениям фасета перечисления';
  }
  return '';
}
// A text as a value of the type: { lex, v, t }; a wrong one raises.
function xdOfText(h, text, t) {
  const prim = xdPrim(t);
  let lex = prim === 'string' || prim === 'union' || prim === 'list' ? text : text.trim();
  if (prim === 'string') {
    for (let x = t; x; x = x.base ? x.base() : null) {
      const ws = x.facets.find((f) => f.kind === 'whiteSpace');
      const mode = ws ? ws.value : x.ns === XML_XS ? { string: 'preserve', normalizedString: 'replace', anySimpleType: null }[x.name] ?? 'collapse' : null;
      if (!mode) continue;
      if (mode !== 'preserve') lex = lex.replace(/[\t\n\r]/g, ' ');
      if (mode === 'collapse') lex = lex.replace(/ +/g, ' ').trim();
      break;
    }
  }
  const wrong = xdWrong(lex, t);
  if (wrong) xdFail(h, `Ошибка проверки данных XDTO:\nЗначение: '${lex}' не соответствует простому типу: ${xdName(t)}` + (wrong.trim() ? '\n' + wrong : ''));
  return { lex, v: xdValue(h, lex, t, prim), t, ...(prim === 'dateTime' && lex.length === 10 ? { loose: true } : {}) };
}
function xdValue(h, lex, t, prim) {
  switch (prim) {
    case 'string': return h.str(lex);
    case 'union': { for (let x = t; x; x = x.base()) if (x.members) { const m = x.members().find((y) => xdWrong(lex, y) === ''); return xdValue(h, lex, m, xdPrim(m)); } return xdUnknown(); }
    case 'decimal': case 'integer': case 'double': { const n = Number(lex); if (!Number.isFinite(n) || lex.replace(/\D/g, '').length > 15) xdUnknown(); return h.num(n); }
    case 'boolean': return h.bool(lex === 'true' || lex === '1');
    case 'date': case 'dateTime': case 'time': {
      const m = /^(?:(\d{4})-(\d\d)-(\d\d))?T?(?:(\d\d):(\d\d):(\d\d))?(?:\.\d+)?(Z|[-+]\d\d:\d\d)?$/.exec(lex);
      const p = [m[1] || '0001', m[2] || '01', m[3] || '01', m[4] || '00', m[5] || '00', m[6] || '00'];
      if (!m[7]) return { k: 'date', v: p.join('') };
      if (prim !== 'dateTime') xdUnknown();
      // A moment with its zone is shown in the time of this computer.
      const d = new Date(`${p[0]}-${p[1]}-${p[2]}T${p[3]}:${p[4]}:${p[5]}${m[7]}`), two = (n) => String(n).padStart(2, '0');
      return { k: 'date', v: String(d.getFullYear()).padStart(4, '0') + two(d.getMonth() + 1) + two(d.getDate()) + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds()), moved: true };
    }
    case 'uuid': return h.uuidOf(lex.toLowerCase());
    case 'bytes': return h.fromBase64(lex) || xdUnknown();
    default: return xdUnknown();
  }
}
const xdDateText = (v) => `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}T${v.slice(8, 10)}:${v.slice(10, 12)}:${v.slice(12, 14)}`;
const XD_KIND_NAMES = { array: 'Массив', null: 'Null', bool: 'Булево', num: 'Число', date: 'Дата', str: 'Строка' };
// A value of the language given to a value type.
function xdOfValue(h, x, t) {
  const v = h.force(x), prim = xdPrim(t);
  const noWay = () => {
    const name = v.k === 'rec' ? (v.exactType ? v.type : null) : v.k === 'struct' ? (v.isMap ? 'Соответствие' : v.columns || v.open ? null : 'Структура') : v.k === 'array' && (v.valueTable || v.valueList || v.tabular || v.fixed) ? null : XD_KIND_NAMES[v.k];
    if (!name) xdUnknown();
    xdFail(h, `Ошибка отображения типов:\nОтображение типа '${name}' в тип '${xdName(t)}'`);
  };
  switch (v.k) {
    case 'str': return xdOfText(h, v.v, t);
    case 'num': return xdOfText(h, h.numText(v), t);
    case 'bool': return xdOfText(h, v.v ? 'true' : 'false', t);
    case 'date': {
      if (!['date', 'dateTime', 'time'].includes(prim)) xdUnknown();
      const s = xdDateText(v.v);
      return xdOfText(h, prim === 'date' ? s.slice(0, 10) : prim === 'time' ? s.slice(11) : s, t);
    }
    case 'rec':
      if (v.host === XD_VALUE) return v.val.t === t ? v.val : xdIsA(v.val.t, t) ? v.val : xdOfText(h, v.val.lex, t);
      if (v.host === XD_OBJECT || v.host === XD_LIST) xdUnknown();
      if (v.uuid) return prim === 'uuid' ? xdOfText(h, v.uuid, t) : noWay();
      if (v.bytes && !v.buffer) return prim === 'bytes' ? xdOfText(h, h.base64(v.bytes), t) : noWay();
      return noWay();
    case 'array': case 'struct': case 'null': return noWay();
    default: return xdUnknown();
  }
}
// The type a value of the language takes where any is allowed.
function xdPlainType(h, x) {
  const v = h.force(x), xs = (n) => xdFactory(h).type(XML_XS, n);
  if (v.k === 'rec' && v.uuid) xdFail(h, `Ошибка отображения типов:\nОтображение типа 'УникальныйИдентификатор' в тип '{${XML_XS}}anySimpleType'`);
  const name = { str: 'string', num: 'decimal', bool: 'boolean', date: 'dateTime' }[v.k];
  return name ? xs(name) : xdUnknown();
}

// ---------- objects ----------
// The content of an object: seq — the values in their order ({ p, val } | { p, obj } | { p, nil } | { text }),
// by — the same by property, extra — the properties an open type got.
const xdData = (rec) => hRaw(rec, 'data') || xdUnknown();
function xdEdit(h, rec) {
  const d = xdData(rec);
  if (!h.forked()) return d;
  const copy = { seq: d.seq.slice(), by: new Map([...d.by].map(([p, list]) => [p, list.slice()])), extra: d.extra.slice() };
  hSet(h, rec, 'data', hostRaw(copy));
  return copy;
}
function xdNew(h, t) {
  if (t.abstract) xdFail(h, `Ошибка создания объекта:\nПопытка создания объекта абстрактного типа '${xdName(t)}'`);
  const rec = hostRec(h, 'ОбъектXDTO', XD_OBJECT, { data: hostRaw({ seq: [], by: new Map(), extra: [] }), owner: hostRaw(null) });
  rec.xtype = t;
  return rec;
}
const xdAllProps = (rec) => { const e = xdData(rec).extra; return e.length ? [...xdProps(rec.xtype), ...e] : xdProps(rec.xtype); };
function xdFind(rec, name) {
  const all = xdAllProps(rec), exact = all.find((p) => p.name === name);
  if (exact) return exact;
  const l = name.toLowerCase(), near = all.filter((p) => p.name.toLowerCase() === l);
  return near.length > 1 ? xdUnknown() : near[0];
}
const xdMany = (p) => p.upper < 0 || p.upper > 1;
const xdHeld = (rec, p) => xdData(rec).by.get(p) || [];
const xdShown = (h, e) => (e.nil ? h.UNDEF : e.obj || e.val.v);
const xdValueRec = (h, val) => { const r = hostRec(h, 'ЗначениеXDTO', XD_VALUE, {}); r.val = val; return r; };
function xdUnownd(h, entry) {
  const o = entry.obj && hRaw(entry.obj, 'owner');
  if (entry.obj && o === undefined) xdUnknown();
  if (o) hSet(h, entry.obj, 'owner', hostRaw(null));
}
function xdDrop(h, rec, test) {
  const d = xdEdit(h, rec);
  const gone = d.seq.filter(test);
  d.seq = d.seq.filter((e) => !gone.includes(e));
  for (const e of gone) if (e.p) { const list = d.by.get(e.p).filter((x) => x !== e); if (list.length) d.by.set(e.p, list); else d.by.delete(e.p); }
  return gone;
}
// The value of a property made of what is given: { val } | { obj } | { nil }.
function xdEntry(h, rec, p, x) {
  const v = h.force(x), t = p.type();
  if (v.k === 'undef') {
    if (v.empty || v.mock) xdUnknown();
    if (!p.nillable) xdFail(h, 'Несоответствие типов XDTO:\nСвойство не может содержать неопределенное значение');
    return { p, nil: true };
  }
  if (v.k === 'rec' && v.host === XD_OBJECT) {
    if (t.kind === 'value') xdFail(h, `Несоответствие свойства и элемента данных XDTO:\nСвойство: '${p.name}'`);
    if (!xdIsA(v.xtype, t)) xdFail(h, `Несоответствие типов XDTO:\nТип '${xdName(v.xtype)}' не соответствует типу '${xdName(t)}'\nТип свойства не соответствует типу значения`);
    return { p, obj: v };
  }
  if (t.any) return { p, val: v.k === 'rec' && v.host === XD_VALUE ? v.val : xdOfValue(h, v, xdPlainType(h, v)) };
  if (t.kind === 'object') {
    if (!['str', 'num', 'bool', 'date'].includes(v.k)) xdUnknown();
    xdFail(h, `Несоответствие типов XDTO:\nТип '${xdName(t)}' не найден\nЗначение не может быть установлено свойству, имеющему объектный тип`);
  }
  return { p, val: xdOfValue(h, v, t) };
}
// Puts the entry: the object given leaves the one it was in.
function xdOwn(h, rec, entry) {
  if (!entry.obj) return;
  const was = hRaw(entry.obj, 'owner');
  if (was === undefined) xdUnknown();
  if (was && was.rec !== rec) xdDrop(h, was.rec, (e) => e.obj === entry.obj);
  hSet(h, entry.obj, 'owner', hostRaw({ rec, p: entry.p }));
}
function xdPush(h, rec, entry) {
  xdOwn(h, rec, entry);
  const d = xdEdit(h, rec);
  d.seq.push(entry);
  if (d.by.has(entry.p)) d.by.get(entry.p).push(entry); else d.by.set(entry.p, [entry]);
}
function xdPut(h, rec, entry) {
  const held = xdHeld(rec, entry.p)[0];
  if (!held) { xdPush(h, rec, entry); return; }
  xdOwn(h, rec, entry);
  const d = xdEdit(h, rec);
  d.seq[d.seq.indexOf(held)] = entry;
  d.by.set(entry.p, [entry]);
  if (held.obj !== entry.obj) xdUnownd(h, held);
}
function xdSetProp(h, rec, p, x) {
  if (xdMany(p)) xdFail(h, 'Несоответствие типов XDTO:\nСвойство является списковым');
  xdPut(h, rec, xdEntry(h, rec, p, x));
}
function xdGetProp(h, rec, p) {
  if (xdMany(p)) return xdListOf(h, rec, p);
  const e = xdHeld(rec, p)[0];
  if (e) return xdShown(h, e);
  return p.def != null ? xdOfText(h, p.def, p.type()).v : h.UNDEF;
}
function xdListOf(h, rec, p) {
  const lists = (rec.lists ||= new Map());
  if (!lists.has(p)) { const r = hostRec(h, 'СписокXDTO', XD_LIST, {}); r.of = rec; r.p = p; lists.set(p, r); }
  return lists.get(p);
}
const xdNoProp = (h, name) => xdFail(h, `Неизвестное свойство:\nСвойство '${name}' не обнаружено`);
// The property an argument names: a name or СвойствоXDTO.
function xdArgProp(h, rec, x) {
  if (x && x.k === 'rec' && x.host === XD_PROPERTY) return xdAllProps(rec).includes(x.p) ? x.p : xdUnknown();
  const name = hStr(x);
  if (name == null) { if (x && ['num', 'bool', 'date', 'array', 'undef'].includes(x.k)) xdFail(h, "Несоответствие типов (параметр номер '1')"); xdUnknown(); }
  return xdFind(rec, name) || xdNoProp(h, name);
}
// Получить("Список[1]/Свойство", "Список.0/Свойство"): the place and the property at its end.
function xdPath(h, rec, x) {
  const path = hStr(x);
  if (path == null || !/[/[.]/.test(path) || xdFind(rec, path)) return null;
  let at = rec;
  for (const [i, step] of path.split('/').entries()) {
    const m = /^([^[\].]+)(?:\[(\d+)\]|\.(\d+))?$/.exec(step);
    if (!m || (i && !at)) xdUnknown();
    const p = xdFind(at, m[1]) || xdNoProp(h, m[1]);
    const last = i === path.split('/').length - 1;
    if (m[2] === undefined && m[3] === undefined) { if (last) return { rec: at, p }; const e = xdHeld(at, p)[0]; at = !xdMany(p) && e && e.obj ? e.obj : xdUnknown(); continue; }
    const e = xdHeld(at, p)[m[2] !== undefined ? Number(m[2]) - 1 : Number(m[3])];
    if (!e) xdFail(h, 'Индекс выходит за границы диапазона');
    if (last) return { entry: e };
    at = e.obj || xdUnknown();
  }
  return null;
}
const XD_FORMS = { Element: 'Элемент', Attribute: 'Атрибут', Text: 'Текст' };
const xdBadType = (t, path) => `Ошибка проверки данных XDTO:\nСтруктура объекта${path ? ` '${path}'` : ''} не соответствует типу: ${xdName(t)}\n`;
const xdBadProp = (t, p, why, path) => xdBadType(t, path) + `Проверка свойства '${p.name}':\n\tформа: ${XD_FORMS[p.form]}\n\tимя: {${p.ns}}${p.local}\n\tтип: ${xdName(p.type())}\n${why}`;
function xdCheck(h, rec, path = '') {
  const t = rec.xtype;
  for (const p of xdProps(t)) if (xdHeld(rec, p).length < p.lower) xdFail(h, xdBadProp(t, p, 'Отсутствует обязательное свойство', path));
  for (const p of xdAllProps(rec)) {
    if (p.upper > 0 && xdHeld(rec, p).length > p.upper) xdUnknown();
    xdHeld(rec, p).forEach((e, i) => { if (e.obj) xdCheck(h, e.obj, path + '/' + p.name + (xdMany(p) ? `[${i + 1}]` : '')); });
  }
}

const XD_OBJECT = {
  closed: true,
  sealed: true,
  // The properties as ЗаполнитьЗначенияСвойств sees them.
  fields: (h, rec) => xdTry(() => xdAllProps(rec).map((p) => [p.name, xdMany(p) ? null : xdGetProp(h, rec, p)])),
  spoil: (h, rec) => hSet(h, rec, 'data', null),
  takes: (h, rec, name, value) => { const p = xdFind(rec, name); return p && !xdMany(p) && (value.k !== 'undef' || p.nillable) ? true : p ? null : false; },
  get: (h, rec, l) => xdTry(() => { const p = xdFind(rec, l); return p ? xdGetProp(h, rec, p) : undefined; }),
  set(h, rec, l, value, name) {
    const r = xdTry(() => {
      const p = xdFind(rec, name);
      if (!p) return false;
      if (xdMany(p)) xdFail(h, `Поле объекта недоступно для записи (${name})`);
      xdSetProp(h, rec, p, value);
      return true;
    });
    if (r === null) hSet(h, rec, 'data', null);
    return r !== false;
  },
  describe: (h, rec) => xdTry(() => xdJson(h, { obj: rec }, null, { name: true }) && (hStr(xdXmlText(h, rec)) || undefined)) || undefined,
  method: (h, rec, l, args) => xdChange(h, rec, l, () => {
    switch (l) {
      case 'тип': case 'type': return xdTypeRec(h, rec.xtype);
      case 'фабрика': case 'factory': return xdtoFactory(h);
      case 'свойства': case 'properties': return xdPropsRec(h, xdAllProps(rec), rec);
      case 'владелец': case 'owner': { const o = hRaw(rec, 'owner'); return o === undefined ? null : o ? o.rec : h.UNDEF; }
      case 'владеющеесвойство': case 'owningproperty': { const o = hRaw(rec, 'owner'); return o === undefined ? null : o ? xdPropRec(h, o.p, o.rec) : h.UNDEF; }
      case 'получить': case 'get': {
        const at = xdPath(h, rec, args[0]);
        if (at && at.entry) return xdShown(h, at.entry);
        const own = at ? at.rec : rec, p = at ? at.p : xdArgProp(h, rec, args[0]);
        if (xdMany(p)) xdFail(h, `Несоответствие свойства и элемента данных XDTO:\nСвойство: '${p.name}'\nСвойство является списковым`);
        return xdGetProp(h, own, p);
      }
      case 'получитьxdto': case 'getxdto': {
        const at = xdPath(h, rec, args[0]);
        const p = at ? at.p : xdArgProp(h, rec, args[0]);
        const e = at && at.entry ? at.entry : xdMany(p) ? xdUnknown() : xdHeld(at ? at.rec : rec, p)[0];
        return !e || e.nil ? (e ? xdUnknown() : h.UNDEF) : e.obj || xdValueRec(h, e.val);
      }
      case 'получитьсписок': case 'getlist': {
        const p = xdArgProp(h, rec, args[0]);
        if (!xdMany(p)) xdFail(h, `Несоответствие свойства и элемента данных XDTO:\nСвойство: '${p.name}'\nСвойство не является списковым`);
        return xdListOf(h, rec, p);
      }
      case 'установить': case 'set': xdSetProp(h, rec, xdArgProp(h, rec, args[0]), args[1] || h.UNDEF); return h.UNDEF;
      case 'установлено': case 'isset': return h.bool(xdHeld(rec, xdArgProp(h, rec, args[0])).length > 0);
      case 'сбросить': case 'unset': { const p = xdArgProp(h, rec, args[0]); xdDrop(h, rec, (e) => e.p === p).forEach((e) => xdUnownd(h, e)); return h.UNDEF; }
      case 'проверить': case 'validate': xdCheck(h, rec); return h.UNDEF;
      case 'последовательность': case 'sequence': {
        if (!rec.xtype.sequenced) return null;
        const r = hostRec(h, 'ПоследовательностьXDTO', XD_SEQUENCE, {});
        r.of = rec;
        return r;
      }
      case 'добавить': case 'add': {
        const form = args[0] && args[0].k === 'enum' ? /\.(Элемент|Атрибут|Element|Attribute)$/.exec(args[0].text) : null;
        const ns = hOk(args[1]) ? hStr(args[1]) : '', local = hStr(args[2]), x = args[3];
        if (!form || ns == null || local == null || !x || x.k !== 'rec' || hOk(args[4]) || !rec.xtype.open) return null;
        const f = /^(Элемент|Element)$/.test(form[1]) ? 'Element' : 'Attribute';
        if ((f === 'Attribute' && ns) || (x.host !== XD_OBJECT && x.host !== XD_VALUE)) return null;
        const pkg = xdFactory(h).package(ns);
        if (pkg && !pkg.qualified) return null;
        const known = xdAllProps(rec).find((p) => p.local === local && p.ns === ns && p.form === f);
        if (known && !xdData(rec).extra.includes(known)) return null;
        xdPush(h, rec, xdExtra(h, rec, known, { form: f, ns, local, type: x.host === XD_OBJECT ? x.xtype : x.val.t }, x.host === XD_OBJECT ? { obj: x } : { val: x.val }));
        return h.UNDEF;
      }
      default: return undefined;
    }
  }),
};
// A property an open type gets; the second value of it makes it a list.
function xdExtra(h, rec, known, made, value) {
  const d = xdEdit(h, rec);
  if (!known) {
    if (xdFind(rec, made.local)) xdUnknown();
    const p = { form: made.form, ns: made.ns, local: made.local, name: made.local, lower: 1, upper: 1, nillable: true, fixed: false, def: null, type: () => made.type, extra: true };
    d.extra.push(p);
    return { p, ...value };
  }
  if (h.forked()) xdUnknown();
  known.upper = -1;
  return { p: known, ...value };
}

const XD_LIST = {
  closed: true,
  sealed: true,
  items: (h, rec) => xdTry(() => xdHeld(rec.of, rec.p).map((e) => xdShown(h, e))),
  outOfRange: 'Индекс находится за границами массива',
  get(h, rec, l) { return l === 'владелец' || l === 'owner' ? rec.of : l === 'владеющеесвойство' || l === 'owningproperty' ? xdPropRec(h, rec.p, rec.of) : undefined; },
  method: (h, rec, l, args) => xdChange(h, rec.of, l, () => {
    const held = () => xdHeld(rec.of, rec.p);
    const index = (x) => { if (!x || x.k !== 'num') xdFail(h, "Несоответствие типов (параметр номер '1')"); const i = Math.trunc(x.v); if (i < 0 || i >= held().length) xdFail(h, 'Значение индекса выходит за границы диапазона'); return i; };
    const rebuild = (list) => {
      const d = xdEdit(h, rec.of), old = held(), at = d.seq.findIndex((e) => e.p === rec.p);
      const seq = d.seq.filter((e) => e.p !== rec.p);
      if (rec.of.xtype.sequenced && old.length > 1 && list.length) xdUnknown();
      seq.splice(at < 0 ? seq.length : at, 0, ...list);
      d.seq = seq;
      if (list.length) d.by.set(rec.p, list); else d.by.delete(rec.p);
      for (const e of old) if (!list.some((x) => x.obj === e.obj)) xdUnownd(h, e);
    };
    switch (l) {
      case 'количество': case 'count': return h.num(held().length);
      case 'получить': case 'get': return xdShown(h, held()[index(args[0])]);
      case 'получитьxdto': case 'getxdto': { const e = held()[index(args[0])]; return e.nil ? null : e.obj || xdValueRec(h, e.val); }
      case 'добавить': case 'add': xdPush(h, rec.of, xdEntry(h, rec.of, rec.p, args[0] || h.UNDEF)); return h.UNDEF;
      case 'вставить': case 'insert': { const list = held().slice(), i = args[0] && args[0].v === list.length ? list.length : index(args[0]); const e = xdEntry(h, rec.of, rec.p, args[1] || h.UNDEF); xdOwn(h, rec.of, e); list.splice(i, 0, e); rebuild(list); return h.UNDEF; }
      case 'установить': case 'set': { const list = held().slice(), i = index(args[0]); const e = xdEntry(h, rec.of, rec.p, args[1] || h.UNDEF); xdOwn(h, rec.of, e); list[i] = e; rebuild(list); return h.UNDEF; }
      case 'удалить': case 'delete': { const list = held().slice(); list.splice(index(args[0]), 1); rebuild(list); return h.UNDEF; }
      case 'очистить': case 'clear': xdDrop(h, rec.of, (e) => e.p === rec.p).forEach((e) => xdUnownd(h, e)); return h.UNDEF;
      default: return undefined;
    }
  }),
};
const XD_SEQUENCE = {
  closed: true,
  method: (h, rec, l, args) => xdChange(h, rec.of, l, () => {
    const seq = xdData(rec.of).seq.filter((e) => !e.p || e.p.form === 'Element');
    const at = () => seq[args[0] && args[0].k === 'num' ? args[0].v : -1] || xdUnknown();
    switch (l) {
      case 'количество': case 'count': return h.num(seq.length);
      case 'получитьтекст': case 'gettext': return at().text != null ? h.str(at().text) : null;
      case 'получитьсвойство': case 'getproperty': return at().p ? xdPropRec(h, at().p, rec.of) : h.UNDEF;
      case 'получитьзначение': case 'getvalue': return at().p ? xdShown(h, at()) : null;
      case 'добавить': case 'add': {
        if (args.length === 1 && hStr(args[0]) != null && rec.of.xtype.mixed) { xdEdit(h, rec.of).seq.push({ text: args[0].v }); return h.UNDEF; }
        return null;
      }
      default: return undefined;
    }
  }),
};
const XD_VALUE = {
  closed: true,
  get(h, rec, l) { return l === 'значение' || l === 'value' ? rec.val.v : l === 'лексическоезначение' || l === 'lexicalvalue' ? h.str(rec.val.v.moved ? xdDateText(rec.val.v.v) : rec.val.lex) : undefined; },
  method(h, rec, l) { return l === 'тип' || l === 'type' ? xdTypeRec(h, rec.val.t) : undefined; },
};

// ---------- the model as the code sees it ----------
const xdRecs = (h) => (h.xdto ||= { types: new Map(), props: new Map(), packages: new Map() });
function xdTypeRec(h, t) {
  const all = xdRecs(h).types;
  if (!all.has(t)) {
    const r = hostRec(h, t.kind === 'object' ? 'ТипОбъектаXDTO' : 'ТипЗначенияXDTO', XD_TYPE, {});
    r.shown = xdName(t);
    r.t = t;
    all.set(t, r);
  }
  return all.get(t);
}
function xdPropRec(h, p, owner) {
  const r = hostRec(h, 'СвойствоXDTO', XD_PROPERTY, {});
  Object.assign(r, { p, of: owner, shown: p.name });
  return r;
}
const xdPropsRec = (h, list, owner) => Object.assign(hostRec(h, 'КоллекцияСвойствXDTO', XD_ITEMS, {}), { list: list.map((p) => xdPropRec(h, p, owner)), names: list.map((p) => p.name) });
const XD_TYPE = {
  closed: true,
  get: (h, rec, l) => xdTry(() => {
    const t = rec.t;
    switch (l) {
      case 'имя': case 'name': return h.str(t.name);
      case 'uriпространстваимен': case 'namespaceuri': return h.str(t.ns);
      case 'базовыйтип': case 'basetype': { const b = t.base ? t.base() : null; return b ? xdTypeRec(h, b) : h.UNDEF; }
      default:
    }
    if (t.kind === 'object') {
      const flag = { 'открытый': 'open', open: 'open', 'абстрактный': 'abstract', abstract: 'abstract', 'последовательный': 'sequenced', sequenced: 'sequenced', 'упорядоченный': 'ordered', ordered: 'ordered', 'смешанный': 'mixed', mixed: 'mixed' }[l];
      if (flag) return h.bool(!!t[flag]);
      return l === 'свойства' || l === 'properties' ? xdPropsRec(h, xdProps(t), null) : undefined;
    }
    if (l === 'фасеты' || l === 'facets') return t.facets.length ? xdFacets(h, t.facets, true) : t.ns === XML_XS ? null : h.UNDEF;
    if (l === 'типэлементасписка' || l === 'listitemtype') return t.item ? xdTypeRec(h, t.item()) : h.UNDEF;
    if (l === 'типычленовобъединения' || l === 'membertypes') return null;
    return undefined;
  }),
  method: (h, rec, l, args) => xdTry(() => {
    if (l === 'этопотомок' || l === 'isdescendant') return args[0] && args[0].t ? h.bool(xdIsA(args[0].t, rec.t)) : null;
    if ((l === 'проверить' || l === 'validate') && rec.t.kind === 'value') { xdOfValue(h, args[0] || h.UNDEF, rec.t); return h.UNDEF; }
    return undefined;
  }),
};
const XD_FACET_KINDS = { length: ['Длина'], minLength: ['МинДлина'], maxLength: ['МаксДлина'], totalDigits: ['КоличествоРазрядов', 'Количество разрядов'], fractionDigits: ['КоличествоРазрядовДробнойЧасти', 'Количество разрядов дробной части'],
  whiteSpace: ['ПробельныеСимволы'], minInclusive: ['МинВключающее'], maxInclusive: ['МаксВключающее'], minExclusive: ['МинИсключающее'], maxExclusive: ['МаксИсключающее'], pattern: ['Образец', 'Образец'], enumeration: ['Перечисление'] };
function xdFacets(h, facets, all) {
  const list = facets.map((f) => {
    const r = hostRec(h, 'ФасетXDTO', XD_FACET, {});
    r.f = f;
    return r;
  });
  return Object.assign(hostRec(h, 'КоллекцияФасетовXDTO', XD_ITEMS, {}), { list, facets: all ? facets : null });
}
const XD_FACET = {
  closed: true,
  get(h, rec, l) {
    if (l === 'значение' || l === 'value') return h.str(rec.f.value);
    if (l === 'вид' || l === 'kind') return { k: 'enum', text: 'ВидФасетаXDTO.' + XD_FACET_KINDS[rec.f.kind][0] };
    return undefined;
  },
};
const XD_PROPERTY = {
  closed: true,
  get: (h, rec, l) => xdTry(() => {
    const p = rec.p;
    switch (l) {
      case 'имя': case 'name': return h.str(p.name);
      case 'локальноеимя': case 'localname': return h.str(p.local);
      case 'uriпространстваимен': case 'namespaceuri': return h.str(p.ns);
      case 'нижняяграница': case 'lowerbound': return h.num(p.lower);
      case 'верхняяграница': case 'upperbound': return h.num(p.upper);
      case 'форма': case 'form': return { k: 'enum', text: 'ФормаXML.' + XD_FORMS[p.form] };
      case 'возможнопустое': case 'nillable': return h.bool(p.nillable);
      case 'фиксированное': case 'fixed': return h.bool(p.fixed);
      case 'значениепоумолчанию': case 'defaultvalue': return p.def == null ? h.UNDEF : xdValueRec(h, xdOfText(h, p.def, p.type()));
      case 'тип': case 'type': return p.extra && !p.type().any && p.read ? xdTypeRec(h, xdFactory(h).type(XML_XS, 'anyType')) : xdTypeRec(h, p.type());
      case 'объектвладелец': case 'ownerobject': return p.extra && rec.of ? rec.of : h.UNDEF;
      case 'типвладелец': case 'ownertype': return p.owner ? xdTypeRec(h, p.owner) : null;
      default: return undefined;
    }
  }),
};
// A collection: properties, facets, packages, the types of a package.
const XD_ITEMS = {
  closed: true,
  items: (h, rec) => rec.list,
  outOfRange: 'Индекс находится за границами массива',
  get: (h, rec, l) => xdTry(() => {
    if (rec.facets) {
      const kind = { 'образцы': 'pattern', patterns: 'pattern', 'перечисления': 'enumeration', enumerations: 'enumeration' }[l];
      if (kind) { const some = rec.facets.filter((f) => f.kind === kind); return some.length ? xdFacets(h, some, false) : h.UNDEF; }
    }
    if (rec.pkg) {
      if (l === 'uriпространстваимен' || l === 'namespaceuri') return h.str(rec.pkg.uri);
      if (l === 'корневыесвойства' || l === 'rootproperties') return xdPropsRec(h, rec.pkg.rootList(), null);
      if (l === 'зависимости' || l === 'dependencies') return xdPackagesRec(h, rec.pkg.imports);
    }
    return undefined;
  }),
  method: (h, rec, l, args) => xdTry(() => {
    if (l === 'количество' || l === 'count') return rec.list ? h.num(rec.list.length) : null;
    if (l !== 'получить' && l !== 'get') return undefined;
    const x = args[0];
    if (x && x.k === 'num') return rec.list ? rec.list[x.v] || null : null;
    if (rec.find) return hStr(x) == null ? null : rec.find(x.v);
    if (rec.names) { const i = rec.names.indexOf(hStr(x)); return i >= 0 ? rec.list[i] : hStr(x) == null ? null : h.UNDEF; }
    if (rec.facets && x && x.k === 'enum') { const i = rec.facets.findIndex((f) => 'ВидФасетаXDTO.' + XD_FACET_KINDS[f.kind][0] === x.text); return i >= 0 ? rec.list[i] : h.UNDEF; }
    return null;
  }),
};
function xdPackageRec(h, uri) {
  const all = xdRecs(h).packages;
  if (!all.has(uri)) {
    const pkg = xdFactory(h).package(uri);
    const r = hostRec(h, 'ПакетXDTO', pkg ? XD_ITEMS : { closed: true, get: (h2, rec, l) => (l === 'uriпространстваимен' || l === 'namespaceuri' ? h2.str(uri) : null), method: () => null }, {});
    if (pkg) { r.pkg = pkg; Object.defineProperty(r, 'list', { get: () => pkg.order.map((n) => xdTypeRec(h, pkg.type(n))), enumerable: false }); r.names = pkg.order; }
    all.set(uri, r);
  }
  return all.get(uri);
}
function xdPackagesRec(h, uris) {
  const factory = xdFactory(h);
  const find = (uri) => (uris ? (uris.includes(uri) ? xdPackageRec(h, uri) : h.UNDEF) : factory.where.has(uri) ? xdPackageRec(h, uri) : factory.known && !XD_PLATFORM.test(uri) && uri !== XML_XS ? h.UNDEF : null);
  return Object.assign(hostRec(h, 'КоллекцияПакетовXDTO', XD_ITEMS, {}), { find, list: uris ? uris.map((u) => xdPackageRec(h, u)) : null });
}

// ---------- XML ----------
// ctx: def — the default namespace, prefixes — namespace -> prefix, xs — the prefix xs is bound, depth.
function xdHead(tag, ns, ctx, extra) {
  let name = tag, attrs = '';
  const at = { ...ctx, depth: ctx.depth + 1 };
  if (ns !== ctx.def && ctx.prefixes.has(ns)) name = ctx.prefixes.get(ns) + ':' + tag;
  else if (ns !== ctx.def) { attrs += ` xmlns="${XML_ESC_ATTR(ns)}"`; at.def = ns; }
  return { name, attrs: attrs + (extra || ''), at };
}
// xsi:type of a value whose type is not the declared one.
function xdTypeAttr(t, at) {
  if (!t.name) xdUnknown();
  if (t.ns === at.def) return { decl: '', attr: ` xsi:type="${t.name}"` };
  if (t.ns === XML_XS) return { decl: '', attr: ` xsi:type="xs:${t.name}"` };
  if (at.prefixes.has(t.ns)) return { decl: '', attr: ` xsi:type="${at.prefixes.get(t.ns)}:${t.name}"` };
  const prefix = 'd' + at.depth + 'p1';
  at.prefixes = new Map(at.prefixes).set(t.ns, prefix);
  return { decl: ` xmlns:${prefix}="${XML_ESC_ATTR(t.ns)}"`, attr: ` xsi:type="${prefix}:${t.name}"` };
}
// A date alone given for a moment: how it is written back is not known.
const xdLexOut = (val) => (val.loose ? xdUnknown() : val.v.moved ? xdDateText(val.v.v) : val.lex);
// The lines of an element; a text beside elements goes on the line it follows.
function xdElement(e, tag, ns, ctx, declared, root) {
  const { name, attrs, at } = xdHead(tag, ns, ctx);
  let own = attrs, type = '';
  const t = e.obj ? e.obj.xtype : e.val ? e.val.t : null;
  const typed = t && (root ? root.explicit : declared && t !== declared && !e.p.extra) ? xdTypeAttr(t, at) : null;
  if (typed) { own += typed.decl; type = typed.attr; }
  // Where the default namespace is the schema's own, xs is bound by the element that leaves it.
  if (!at.xs && at.def !== XML_XS) { own += ` xmlns:xs="${XML_XS}"`; at.xs = true; }
  if (root) own += ` xmlns:xsi="${XML_XSI}"`;
  own += type;
  if (e.nil) return ['<' + name + own + ' xsi:nil="true"/>'];
  if (e.val) { const x = xdLexOut(e.val); return [x === '' ? '<' + name + own + '/>' : '<' + name + own + '>' + XML_ESC(x) + '</' + name + '>']; }
  const rec = e.obj, d = xdData(rec), props = xdAllProps(rec);
  for (const p of props) {
    if (p.form !== 'Attribute') continue;
    for (const x of d.by.get(p) || []) {
      if (p.ns || !x.val || /[\n\r\t]/.test(x.val.lex)) xdUnknown();
      own += ` ${p.local}="${XML_ESC_ATTR(xdLexOut(x.val))}"`;
    }
  }
  const content = rec.xtype.sequenced ? d.seq.filter((x) => !x.p || x.p.form !== 'Attribute') : props.filter((p) => p.form !== 'Attribute').flatMap((p) => d.by.get(p) || []);
  if (!content.length) return ['<' + name + own + '/>'];
  const lines = ['<' + name + own + '>'];
  let text = false;
  for (const x of content) {
    text = x.text != null || x.p.form === 'Text';
    if (text) lines[lines.length - 1] += XML_ESC(x.text ?? xdLexOut(x.val));
    else lines.push(...xdElement(x, x.p.local, x.p.ns, at, x.p.type()).map((s) => '\t' + s));
  }
  if (text) lines[lines.length - 1] += '</' + name + '>'; else lines.push('</' + name + '>');
  return lines;
}
function xdRootLines(entry, tag, ns, explicit) {
  const t = entry.obj ? entry.obj.xtype : entry.val.t;
  const name = tag || t.name, uri = ns ?? t.ns;
  if (!name) xdUnknown();
  // Bound to the root itself: xs is the default namespace of a value of its type.
  return xdElement(entry, name, uri, { def: null, prefixes: new Map(), xs: false, depth: 0 }, null, { explicit });
}
const xdXmlText = (h, rec) => h.str(xdRootLines({ obj: rec }, null, null, false).join('\n').replaceAll(` xmlns:xs="${XML_XS}" xmlns:xsi="${XML_XSI}"`, ''));

const xdAttrOf = (n, ns, name) => { const a = n.attrs.find((x) => x.ns === ns && x.local === name); return a ? a.value : null; };
const xdIsNsAttr = (a) => a.name === 'xmlns' || a.name.startsWith('xmlns:') || a.ns === XML_XSI;
// The element at i as a value of the type: { val } | { obj } | { nil }.
function xdRead(h, nodes, i, declared) {
  const n = nodes[i];
  if (n.end === undefined) xdUnknown();
  let t = declared;
  const given = xdAttrOf(n, XML_XSI, 'type');
  if (given != null) {
    const [p, l] = given.includes(':') ? given.split(':') : ['', given];
    const own = n.map.get(p) == null ? null : xdFactory(h).type(n.map.get(p), l);
    if (!own || !(xdIsA(own, t) || t.any)) xdUnknown();
    t = own;
  }
  if (xdAttrOf(n, XML_XSI, 'nil') === 'true') return { nil: true };
  let text = '', elements = false;
  for (let j = i + 1; j < n.end; j++) { const x = nodes[j]; if (x.t === 'start') { elements = true; j = x.end; } else if (x.t === 'text' || x.t === 'cdata' || x.t === 'entity') text += x.value; else if (x.t === 'error') xdUnknown(); }
  if (t.kind === 'value') { if (elements) xdUnknown(); return { val: xdOfText(h, text, t) }; }
  if (t.any && given == null && declared !== null && !elements && text.trim() && !n.attrs.some((a) => !xdIsNsAttr(a)) && nodes.xdRoot !== i) return { val: xdOfText(h, text, xdFactory(h).type(XML_XS, 'string')) };
  return { obj: xdReadObject(h, nodes, i, t) };
}
function xdReadObject(h, nodes, i, t) {
  const n = nodes[i], rec = xdNew(h, t), props = xdProps(t);
  const nested = nodes.xdRoot !== i;
  const bad = (text) => (nested ? xdUnknown() : xdFail(h, text));
  const extra = (form, ns, local, value) => {
    if (!t.open) bad(xdBadType(t));
    const known = xdData(rec).extra.find((p) => p.local === local && p.ns === ns && p.form === form);
    const e = xdExtra(h, rec, known, { form, ns, local, type: value.obj ? value.obj.xtype : value.val ? value.val.t : xdFactory(h).type(XML_XS, 'anyType') }, value);
    e.p.read = true;
    xdPush(h, rec, e);
  };
  const string = xdFactory(h).type(XML_XS, 'string');
  for (const a of n.attrs) {
    if (xdIsNsAttr(a)) continue;
    const p = props.find((x) => x.form === 'Attribute' && x.local === a.local && x.ns === (a.ns || ''));
    if (p) xdPush(h, rec, { p, val: xdOfText(h, a.value, p.type()) }); else extra('Attribute', a.ns || '', a.local, { val: xdOfText(h, a.value, string) });
  }
  const order = props.filter((p) => p.form === 'Element'), textProp = props.find((p) => p.form === 'Text');
  let at = 0;
  let text = '';
  for (let j = i + 1; j < n.end; j++) {
    const x = nodes[j];
    if (x.t === 'text' || x.t === 'cdata' || x.t === 'entity') {
      if (textProp) { text += x.value; continue; }
      if (x.blank || !x.value.trim()) continue;
      if (!t.any) xdUnknown();
      xdEdit(h, rec).seq.push({ text: x.value });
      continue;
    }
    if (x.t !== 'start') continue;
    const k = order.findIndex((p) => p.local === x.local && p.ns === (x.ns || ''));
    if (k < 0) { extra('Element', x.ns || '', x.local, xdRead(h, nodes, j, xdFactory(h).type(XML_XS, 'anyType'))); j = x.end; continue; }
    const p = order[k];
    if (t.ordered) {
      const full = p.upper > 0 && xdHeld(rec, p).length >= p.upper;
      // The first required property not met yet, from the place reached on.
      const late = k < at || full;
      // A property that may be repeated is named too, when the order is broken.
      const missing = order.slice(at, late ? undefined : k).find((q) => (late ? q.lower > 0 && (q.upper < 0 || xdHeld(rec, q).length < q.upper) : xdHeld(rec, q).length < q.lower));
      if (!late && missing) bad(xdBadProp(t, p, 'Не установлено значение одного из следующих свойств: ' + missing.name));
      if (late) { if (missing) bad(xdBadProp(t, p, 'Не установлено значение одного из следующих свойств: ' + missing.name)); xdUnknown(); }
      at = k;
    } else if (p.upper > 0 && xdHeld(rec, p).length >= p.upper) xdUnknown();
    const value = xdRead(h, nodes, j, p.type());
    if (value.nil && !p.nillable) xdUnknown();
    xdPush(h, rec, { p, ...value });
    j = x.end;
  }
  if (textProp) xdPush(h, rec, { p: textProp, val: xdOfText(h, text, textProp.type()) });
  for (const p of props) if (xdHeld(rec, p).length < p.lower) bad(xdBadProp(t, p, 'Отсутствует обязательное свойство'));
  return rec;
}

// ---------- JSON ----------
const xdJsonText = (s) => JSON.stringify(s).replace(/[\u007f-\u00a0]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
// A value as { json } pieces: a scalar's text, an array of lines' parts or an object of them.
function xdJson(h, e, declared, root) {
  if (e.nil) return 'null';
  const t = e.obj ? e.obj.xtype : e.val.t;
  let body;
  if (e.val) {
    const prim = xdPrim(t);
    body = e.val.v.k === 'num' ? (prim === 'decimal' ? xdLexOut(e.val) : prim === 'integer' && t.name === 'integer' ? xdJsonText(xdLexOut(e.val)) : xdUnknown()) : e.val.v.k === 'bool' ? String(e.val.v.v) : xdJsonText(xdLexOut(e.val));
  } else {
    const d = xdData(e.obj);
    if (d.extra.length || d.seq.some((x) => x.text != null)) xdUnknown();
    body = { members: xdProps(t).filter((p) => d.by.has(p)).map((p) => {
      if (p.form === 'Text') xdUnknown();
      const list = d.by.get(p).map((x) => xdJson(h, x, p.type(), null));
      return [p.name, xdMany(p) ? { items: list } : list[0]];
    }) };
  }
  const typed = root ? root.explicit : declared && t !== declared;
  if (!root && !typed) return body;
  const head = !typed ? [] : t.ns === XML_XS ? [['#type', xdJsonText('jxs:' + t.name)]] : t.name ? [['#ns', xdJsonText(t.ns)], ['#type', xdJsonText(t.name)]] : xdUnknown();
  return { members: [...head, ['#value', body]] };
}
function xdJsonLines(j, nl) {
  if (typeof j === 'string') return j;
  const list = j.members ? j.members.map(([k, v]) => xdJsonText(k) + ': ' + xdJsonLines(v, nl)) : j.items.map((v) => xdJsonLines(v, nl));
  const [open, close] = j.members ? '{}' : '[]';
  return list.length ? open + nl + list.join(',' + nl) + nl + close : xdUnknown();
}
function xdOfJson(h, j, t, root) {
  if (j && typeof j === 'object' && !Array.isArray(j) && Object.hasOwn(j, '#value')) {
    if (j['#type'] != null) {
      const [ns, name] = /^jxs:/.test(j['#type']) ? [XML_XS, j['#type'].slice(4)] : [j['#ns'], j['#type']];
      const own = ns == null ? null : xdFactory(h).type(ns, name);
      if (!own || !(t.any || xdIsA(own, t))) xdUnknown();
      return xdOfJson(h, j['#value'], own, root);
    }
    return xdOfJson(h, j['#value'], t, root);
  }
  if (j === null) return { nil: true };
  if (typeof j !== 'object') { if (t.kind !== 'value') xdUnknown(); return { val: xdOfText(h, String(j), t) }; }
  if (t.kind !== 'object' || t.any || Array.isArray(j)) xdUnknown();
  const rec = xdNew(h, t), props = xdProps(t);
  let at = -1;
  for (const [key, x] of Object.entries(j)) {
    const p = props.find((q) => q.name === key), k = props.indexOf(p);
    if (!p || p.form === 'Text' || k <= at || (Array.isArray(x) && !xdMany(p))) xdUnknown();
    at = k;
    for (const y of xdMany(p) && Array.isArray(x) ? x : [x]) { const e = xdOfJson(h, y, p.type(), false); if (e.nil && !p.nillable) xdUnknown(); xdPush(h, rec, { p, ...e }); }
  }
  for (const p of props) if (xdHeld(rec, p).length < p.lower) { if (!root) xdUnknown(); xdFail(h, xdBadProp(t, p, 'Отсутствует обязательное свойство')); }
  return { obj: rec };
}

// ---------- the factory ----------
const XD_FACTORY = {
  closed: true,
  get(h, rec, l) { return l === 'пакеты' || l === 'packages' ? (xdFactory(h).known ? (rec.packs ||= xdPackagesRec(h, null)) : null) : undefined; },
  method: (h, rec, l, args) => xdTry(() => {
    const typeArg = (x) => (x && x.k === 'rec' && x.t && x.host === XD_TYPE ? x.t : null);
    switch (l) {
      case 'тип': case 'type': {
        const q = args[0] && args[0].k === 'rec' && args.length === 1 ? ['uriпространстваимен', 'локальноеимя'].map((n) => hStr(h.member(args[0], n))) : [hStr(args[0]), hStr(args[1])];
        if (q.includes(null)) return null;
        const t = xdFactory(h).type(...q);
        return t ? xdTypeRec(h, t) : t === undefined || q[0] === XML_XS || !q[0] ? h.UNDEF : null;
      }
      case 'создать': case 'create': {
        const t = typeArg(args[0]);
        if (!t) { if (args[0] && ['undef', 'str', 'num', 'bool', 'array'].includes(args[0].k) && !args[0].mock) xdFail(h, "Несоответствие типов (параметр номер '1')"); return null; }
        if (t.kind === 'object') return args.length > 1 ? null : xdNew(h, t);
        return args.length > 1 ? xdValueRec(h, xdOfValue(h, args[1], t)) : null;
      }
      case 'записатьxml': case 'writexml': {
        const w = args[0], x = args[1];
        if (args.length > 6) xdFail(h, 'Слишком много фактических параметров');
        if (x && ['str', 'num', 'bool', 'date'].includes(x.k)) xdFail(h, "Несоответствие типов (параметр номер '2')");
        if (args[4] && args[4].k === 'enum' && !/^(ФормаXML|XMLForm)\./.test(args[4].text)) xdFail(h, "Несоответствие типов (параметр номер '5')");
        if (args[5] && args[5].k === 'enum' && !/^(НазначениеТипаXML|XMLTypeAssignment)\./.test(args[5].text)) xdFail(h, "Несоответствие типов (параметр номер '6')");
        if (!w || w.k !== 'rec') return null;
        const lines = xdTry(() => {
          const entry = x && x.host === XD_OBJECT ? { obj: x } : x && x.host === XD_VALUE ? { val: x.val } : xdUnknown();
          const name = (a) => (hOk(a) ? hStr(a) ?? xdUnknown() : null);
          if (hOk(args[4]) && !/\.(Элемент|Element)$/.test(args[4].text || '')) xdUnknown();
          const tag = name(args[2]);
          if (tag && !/^[\p{L}_][\p{L}\p{N}\p{M}_.\-·]*$/u.test(tag)) xdFail(h, 'Недопустимое имя XML');
          return xdRootLines(entry, tag, name(args[3]), hOk(args[5]) && /\.(Явное|Explicit)$/.test(args[5].text || ''));
        });
        xmlWriteBlock(w, lines);
        return h.UNDEF;
      }
      case 'прочитатьxml': case 'readxml': {
        const at = xmlReaderAt(h, args[0]);
        const read = !at ? null : xdTry(() => {
          const t = hOk(args[1]) ? typeArg(args[1]) || xdUnknown() : null, n = at.nodes[at.pos];
          if (hOk(args[2])) xdUnknown();
          if (!t) { const pkg = xdFactory(h).package(n.ns || ''); if (pkg && pkg.root(n.local)) xdUnknown(); }
          const nodes = Object.assign(at.nodes.slice(), { xdRoot: at.pos });
          const e = xdRead(h, nodes, at.pos, t || xdFactory(h).type(XML_XS, 'anyType'));
          return e.nil ? xdUnknown() : e.obj || xdValueRec(h, e.val);
        });
        if (at) xmlReaderPass(h, args[0], at, read);
        return read;
      }
      case 'записатьjson': case 'writejson': {
        const w = args[0], x = args[1];
        if (!w || w.k !== 'rec') return null;
        const entry = x && x.host === XD_OBJECT ? { obj: x } : x && x.host === XD_VALUE ? { val: x.val } : null;
        const explicit = hOk(args[2]) && /\.(Явное|Explicit)$/.test(args[2].text || '');
        // Written by the default settings as the platform does: a line for each value, no indents.
        h.jsonWrite(w, entry ? xdTry(() => xdJsonLines(xdJson(h, entry, null, { explicit }), '\r\n')) : null);
        return h.UNDEF;
      }
      case 'прочитатьjson': case 'readjson': {
        const t = typeArg(args[1]), text = h.jsonWhole(args[0]);
        if (!t || text == null || args.slice(2).some(hOk)) return null;
        let j;
        try { j = JSON.parse(text); } catch { return null; }
        const e = xdOfJson(h, j, t, true);
        return e.nil ? null : e.obj || xdValueRec(h, e.val);
      }
      case 'привести': case 'cast': if (args[1] && ['str', 'num', 'bool', 'date'].includes(args[1].k)) xdFail(h, "Несоответствие типов (параметр номер '2')"); return null;
      case 'экспортсхемыxml': case 'exportxmlschema': case 'экспортмоделиxdto': case 'exportxdtomodel': return null;
      default: return undefined;
    }
  }),
};
export function xdtoFactory(h) { return (h.xdtoFactory ||= hostRec(h, 'ФабрикаXDTO', XD_FACTORY, {})); }

const XD_QNAME = {
  closed: true,
  get(h, rec, l) { return l === 'uriпространстваимен' || l === 'namespaceuri' ? rec.q[0] : l === 'локальноеимя' || l === 'localname' ? rec.q[1] : undefined; },
};
/** Новый РасширенноеИмяXML(URI, Имя). */
export function xmlExpandedName(h, args) {
  if (args.length !== 2 || args.some((x) => hStr(x) == null)) return null;
  return Object.assign(hostRec(h, 'РасширенноеИмяXML', XD_QNAME, {}), { q: args });
}
