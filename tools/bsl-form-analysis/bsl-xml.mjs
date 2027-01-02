// ЧтениеXML, ПостроительDOM with ДокументDOM, ЗаписьDOM, XPath of a document and
// СериализаторXDTO of plain values, as 1C 8.3.27 computes them (bsl-host.1c.json).
// The objects keep what changes in the journaled box of their record (bsl-host.mjs):
// a branch of an unknown condition puts it back.
import { hostRec, hostRaw, hRaw, hSet, hKnown, hStr, hNum, hOk } from './bsl-host.mjs';
import { numberIn } from './bsl-builtins.mjs';
import { refById, refId, refSpelling, refTypeOf } from './mocks.mjs';
import { mapFields } from './bsl-map-order.mjs';
import { storageBytes } from './bsl-intern.mjs';
import { binBase64 } from './bsl-binary.mjs';
import { xmlWriteBlock, xmlWriting } from './bsl-markup.mjs';
import { dcsOfReader } from './bsl-dcs.mjs';

const XML_NS = 'http://www.w3.org/2000/xmlns/';
const XML_LANG_NS = 'http://www.w3.org/XML/1998/namespace';
export const XML_XS = 'http://www.w3.org/2001/XMLSchema';
export const XML_XSI = 'http://www.w3.org/2001/XMLSchema-instance';
export const XML_CORE = 'http://v8.1c.ru/8.1/data/core';
const XML_NAME = /[\p{L}_:][\p{L}\p{N}\p{M}_:.\-·]*/uy;

// ---------- the text as nodes ----------
// { t: start | end | text | pi | entity | error, … } in the order the reader gives them;
// an error is the last one: the nodes before it are read, reading it fails. Comments are
// not nodes (ЧтениеXML skips them); text and CDATA side by side are one text.
const xmlParsed = new Map();
export function xmlNodes(text) {
  const kept = xmlParsed.get(text);
  if (kept) return kept;
  const out = xmlParse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  if (xmlParsed.size > 50) xmlParsed.clear();
  xmlParsed.set(text, out);
  return out;
}

function xmlParse(s) {
  const out = [];
  const entities = new Map([['lt', '<'], ['gt', '>'], ['amp', '&'], ['quot', '"'], ['apos', "'"]]);
  const own = new Set();
  const error = (at, msg, soft) => {
    const before = s.slice(0, at);
    const line = before.split('\n').length;
    const col = at - (before.lastIndexOf('\n') + 1) + 1;
    out.push({ t: 'error', text: 'Ошибка разбора XML:  - [' + line + ',' + col + ']\n' + (soft ? 'Ошибка' : 'Фатальная ошибка') + ': \n' + msg + '\n' });
    return out;
  };
  // The line of a place; places only grow, so the count goes on from the last one.
  let lineOf = 1, lineTo = 0;
  const lineAt = (i) => { for (let k = s.indexOf('\n', lineTo); k >= 0 && k < i; k = s.indexOf('\n', k + 1)) { lineOf++; lineTo = k + 1; } return lineOf; };
  const nameAt = (i) => { XML_NAME.lastIndex = i; const m = XML_NAME.exec(s); return m ? m[0] : ''; };
  const space = (i) => { while (i < s.length && ' \t\r\n'.includes(s[i])) i++; return i; };
  // &…; at i: { text, end } | { entity, end } | { fail: [at, message] }.
  const reference = (i) => {
    const num = /&#(?:x([0-9a-fA-F]+)|([0-9]+));/y;
    num.lastIndex = i;
    const m = num.exec(s);
    if (m) {
      const code = m[1] ? parseInt(m[1], 16) : Number(m[2]);
      if (!(code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) && code !== 0xfffe && code !== 0xffff))) return { fail: [num.lastIndex, 'xmlParseCharRef: invalid xmlChar value ' + code] };
      return { text: String.fromCodePoint(code), end: num.lastIndex };
    }
    const name = nameAt(i + 1);
    if (!name) return { fail: [i + 1, 'xmlParseEntityRef: no name'] };
    const end = i + 1 + name.length;
    if (s[end] !== ';') return { fail: [end, "EntityRef: expecting ';'"] };
    if (!entities.has(name)) return { fail: [end + 1, "Entity '" + name + "' not defined"] };
    return own.has(name) ? { entity: name, text: entities.get(name), end: end + 1 } : { text: entities.get(name), end: end + 1 };
  };

  if (!s) return error(0, 'Extra content at the end of the document');
  let i = 0;
  const stack = [];
  let root = false;
  let lastOpen = 0;
  if (s.startsWith('<?xml') && /\s/.test(s[5] || '')) {
    const end = s.indexOf('?>');
    if (end < 0) return error(s.length, "parsing XML declaration: '?>' expected");
    i = end + 2;
  }
  let run = null;
  const text = (t, blank) => { if (!run) out.push(run = { t: 'text', value: '', blank: true }); run.value += t; if (!blank) run.blank = false; };
  while (true) {
    if (!stack.length) {
      const from = space(i);
      if (from >= s.length) return root ? out : error(from, root === false && !s.trim() ? 'Document is empty' : 'Extra content at the end of the document');
      if (s[from] !== '<' || (root && !/^<[!?]/.test(s.slice(from, from + 2)))) return error(root ? from : from, root ? 'Extra content at the end of the document' : 'Document is empty');
      i = from;
    }
    if (i >= s.length) return error(lastOpen, 'Extra content at the end of the document');
    if (s[i] !== '<') {
      const c = s[i];
      if (c === '&') {
        const r = reference(i);
        if (r.fail) return error(r.fail[0], r.fail[1]);
        if (r.entity) { run = null; out.push({ t: 'entity', name: r.entity, value: r.text }); } else text(r.text, false);
        i = r.end;
        continue;
      }
      let j = i;
      while (j < s.length && s[j] !== '<' && s[j] !== '&') j++;
      const part = s.slice(i, j);
      // eslint-disable-next-line no-control-regex
      const bad = /[\x00-\x08\x0b\x0c\x0e-\x1f]/.exec(part);
      if (bad) return error(i + bad.index, 'PCDATA invalid Char value ' + part.charCodeAt(bad.index));
      text(part, !part.trim());
      i = j;
      continue;
    }
    if (s.startsWith('<!--', i)) {
      const end = s.indexOf('-->', i + 4);
      if (end < 0) return error(s.length, 'Comment not terminated');
      run = null;
      // Not a node of the reader; a document made of it has them: before which node each stands.
      (out.comments ||= []).push({ at: out.length, value: s.slice(i + 4, end) });
      i = end + 3;
      continue;
    }
    if (s.startsWith('<![CDATA[', i) && stack.length) {
      const end = s.indexOf(']]>', i + 9);
      if (end < 0) return error(s.length, 'CData section not finished');
      text(s.slice(i + 9, end), false);
      i = end + 3;
      continue;
    }
    if (s.startsWith('<!DOCTYPE', i) && !root) {
      let depth = 0, j = i, quote = '';
      for (; j < s.length; j++) {
        const c = s[j];
        if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c;
        else if (c === '[') depth++;
        else if (c === ']') depth--;
        else if (c === '>' && !depth) break;
      }
      for (const m of s.slice(i, j).matchAll(/<!ENTITY\s+([^\s%]+)\s+(?:"([^"]*)"|'([^']*)')\s*>/g)) { entities.set(m[1], m[2] ?? m[3]); own.add(m[1]); }
      i = j + 1;
      continue;
    }
    if (s.startsWith('<?', i)) {
      const name = nameAt(i + 2);
      if (/^xml$/i.test(name)) return error(i + 2 + name.length, 'XML declaration allowed only at the start of the document');
      const end = s.indexOf('?>', i + 2);
      if (!name || end < 0) return error(s.length, 'PI ' + name + ' never end ...');
      run = null;
      out.push({ t: 'pi', name, value: s.slice(space(i + 2 + name.length), end) });
      i = end + 2;
      continue;
    }
    run = null;
    if (s[i + 1] === '/') {
      const name = nameAt(i + 2);
      const end = space(i + 2 + name.length);
      if (s[end] !== '>') return error(end, "expected '>'");
      const open = stack.pop();
      if (open.name !== name) return error(end + 1, 'Opening and ending tag mismatch: ' + open.name + ' line ' + open.line + ' and ' + name);
      out.push({ t: 'end', name: open.name, prefix: open.prefix, local: open.local, ns: open.ns, map: open.map });
      out[open.at].end = out.length - 1;
      i = end + 1;
      continue;
    }
    const name = nameAt(i + 1);
    if (!name) return error(i + 1, 'StartTag: invalid element name');
    let j = i + 1 + name.length;
    const attrs = [];
    while (true) {
      const from = space(j);
      if (s[from] === '>' || (s[from] === '/' && s[from + 1] === '>')) { j = from; break; }
      if (from >= s.length) return error(from, "Couldn't find end of Start Tag " + name + ' line ' + s.slice(0, i).split('\n').length);
      const an = nameAt(from);
      if (!an || from === j) { error(from, an ? 'attributes construct error' : 'error parsing attribute name'); out[out.length - 1].tag = name.replace(/^.*:/, '') + ' line ' + lineAt(i); return out; }
      let at = space(from + an.length);
      if (s[at] !== '=') return error(at, 'Specification mandates value for attribute ' + an);
      at = space(at + 1);
      const q = s[at];
      if (q !== '"' && q !== "'") return error(at, 'AttValue: " or \' expected');
      let value = '';
      for (at++; at < s.length && s[at] !== q;) {
        if (s[at] === '<') return error(at, "Unescaped '<' not allowed in attributes values");
        if (s[at] === '&') { const r = reference(at); if (r.fail) return error(r.fail[0], r.fail[1]); value += r.text; at = r.end; continue; }
        value += '\t\r\n'.includes(s[at]) ? ' ' : s[at];
        at++;
      }
      if (at >= s.length) return error(at, 'AttValue: \' expected');
      attrs.push({ name: an, value });
      j = at + 1;
    }
    const twice = attrs.find((a, n) => attrs.findIndex((b) => b.name === a.name) < n);
    if (twice) return error(j, 'Attribute ' + twice.name + ' redefined');
    const parent = stack.length ? stack[stack.length - 1].map : new Map([['xml', XML_LANG_NS]]);
    const decl = attrs.filter((a) => a.name === 'xmlns' || a.name.startsWith('xmlns:'));
    const map = decl.length ? new Map(parent) : parent;
    for (const a of decl) map.set(a.name === 'xmlns' ? '' : a.name.slice(6), a.value);
    const split = (n) => { const k = n.indexOf(':'); return k > 0 ? [n.slice(0, k), n.slice(k + 1)] : ['', n]; };
    const [prefix, local] = split(name);
    if (prefix && !map.has(prefix)) return error(i + 1 + name.length, 'Namespace prefix ' + prefix + ' on ' + local + ' is not defined', true);
    for (const a of attrs) {
      [a.prefix, a.local] = split(a.name);
      a.ns = a.name === 'xmlns' || a.prefix === 'xmlns' ? XML_NS : a.prefix ? map.get(a.prefix) : '';
      if (a.ns === undefined) return error(j, 'Namespace prefix ' + a.prefix + ' for ' + a.local + ' on ' + name + ' is not defined', true);
    }
    const el = { name, prefix, local, ns: map.get(prefix) || '', map, line: lineAt(i), at: out.length };
    root = true;
    // The namespaces are read before the other attributes.
    if (decl.length) attrs.splice(0, attrs.length, ...decl, ...attrs.filter((a) => a.ns !== XML_NS));
    out.push({ t: 'start', name, prefix, local, ns: el.ns, attrs, map, line: el.line });
    if (s[j] === '/') {
      out.push({ t: 'end', name, prefix, local, ns: el.ns, map });
      out[el.at].end = out.length - 1;
      out[el.at].short = true;
      i = j + 2;
    } else { stack.push(el); lastOpen = i = j + 1; }
  }
}

// ---------- ЧтениеXML ----------
const XML_TYPES = { comment: 'Комментарий', cdata: 'СекцияCDATA', start: 'НачалоЭлемента', end: 'КонецЭлемента', text: 'Текст', pi: 'ИнструкцияОбработки', entity: 'СсылкаНаСущность', attr: 'Атрибут' };
const xmlNodeType = (n) => ({ k: 'enum', text: 'ТипУзлаXML.' + (n ? XML_TYPES[n.t] : 'Ничего') });

// The state: text (raw: the nodes, null — not known), pos (a number), attr (-1 or the attribute read).
export function xmlReader(h, name) {
  return hostRec(h, name || 'ЧтениеXML', XML_READER, { nodes: hostRaw([]), pos: hNum(-1), attr: hNum(-1) });
}
export function xmlReaderText(h, rec, text) {
  hSet(h, rec, 'nodes', text == null ? null : hostRaw(xmlNodes(text)));
  hSet(h, rec, 'pos', hNum(-1));
  hSet(h, rec, 'attr', hNum(-1));
}
function xmlState(rec) {
  const nodes = hRaw(rec, 'nodes'), pos = hKnown(rec, 'pos'), attr = hKnown(rec, 'attr');
  return nodes && pos !== undefined && attr !== undefined ? { nodes, pos, attr } : null;
}
// The next node the reader stops at; false at the end.
function xmlStep(h, rec, st) {
  const keep = rec.props.get('игнорироватьпробелы') || rec.props.get('ignorewhitespace');
  if (keep && keep.k !== 'bool') return null;
  let p = st.pos + 1;
  while (p < st.nodes.length && st.nodes[p].t === 'text' && st.nodes[p].blank && !(keep && !keep.v)) p++;
  const n = st.nodes[p];
  if (n && n.t === 'error') h.fail(n.text, h.hostNode);
  hSet(h, rec, 'pos', hNum(Math.min(p, st.nodes.length)));
  hSet(h, rec, 'attr', hNum(-1));
  st.pos = Math.min(p, st.nodes.length); st.attr = -1;
  return !!n;
}
// The value of an attribute xml:… of the element read or of one around it.
function xmlAround(st, local) {
  let depth = 0;
  for (let p = Math.min(st.pos, st.nodes.length - 1); p >= 0; p--) {
    const n = st.nodes[p];
    if (n.t === 'end' && p !== st.pos) depth++;
    else if (n.t === 'start' && depth && p !== st.pos) depth--;
    else if (n.t === 'start') { const a = n.attrs.find((x) => x.local === local && x.ns === XML_LANG_NS); if (a) return a.value; }
  }
  return null;
}
const xmlFindAttr = (n, args) => {
  const attrs = n && n.t === 'start' ? n.attrs : [];
  const x = args[0];
  if (x && x.k === 'num') return attrs[Math.trunc(x.v)];
  if (hStr(x) == null) return null;
  const ns = hOk(args[1]) ? hStr(args[1]) : undefined;
  if (ns === null) return null;
  return attrs.find((a) => (ns === undefined ? a.name === x.v : a.local === x.v && a.ns === ns));
};
export const XML_READER = {
  closed: true,
  method(h, rec, l, args) {
    if (rec.domSteps) { const own = DOM_EXTRA.readerMethod(h, rec, l, args); if (own !== undefined) return own; }
    if (l === 'установитьстроку' || l === 'setstring') { xmlReaderText(h, rec, hStr(args[0])); return h.UNDEF; }
    if (l === 'открытьфайл' || l === 'openfile') { xmlReaderText(h, rec, h.hostText(args[0], 'utf-8', 'xml')); return h.UNDEF; }
    if (l === 'открытьпоток' || l === 'openstream') { xmlReaderText(h, rec, h.hostStreamText(args[0], 'utf-8')); return h.UNDEF; }
    if (l === 'закрыть' || l === 'close') { hSet(h, rec, 'nodes', hostRaw([])); hSet(h, rec, 'pos', hNum(-1)); hSet(h, rec, 'attr', hNum(-1)); return h.UNDEF; }
    const st = xmlState(rec);
    if (!st) return null;
    const cur = st.nodes[st.pos];
    switch (l) {
      case 'прочитать': case 'read': { const r = xmlStep(h, rec, st); return r === null ? null : h.bool(r); }
      case 'первоеобъявление': case 'firstdeclaration': case 'следующееобъявление': case 'nextdeclaration': return h.bool(false);
      case 'первыйатрибут': case 'firstattribute': {
        if (!cur || cur.t !== 'start' || !cur.attrs.length) return h.bool(false);
        hSet(h, rec, 'attr', hNum(0));
        return h.bool(true);
      }
      case 'следующийатрибут': case 'nextattribute':
      case 'прочитатьатрибут': case 'readattribute': {
        if (!cur || cur.t !== 'start' || st.attr + 1 >= cur.attrs.length) return h.bool(false);
        hSet(h, rec, 'attr', hNum(st.attr + 1));
        return h.bool(true);
      }
      // Reading an attribute by its name or number, or their count, returns the reader to the element.
      case 'количествоатрибутов': case 'attributecount':
        hSet(h, rec, 'attr', hNum(-1));
        return h.num(cur && (cur.t === 'start' || rec.domSteps) && cur.attrs ? cur.attrs.length : 0);
      case 'значениеатрибута': case 'attributevalue': case 'получитьатрибут': case 'getattribute': case 'имяатрибута': case 'attributename':
      case 'локальноеимяатрибута': case 'attributelocalname': case 'uriпространстваименатрибута': case 'attributenamespaceuri': case 'префиксатрибута': case 'attributeprefix': {
        const a = xmlFindAttr(cur, args);
        hSet(h, rec, 'attr', hNum(-1));
        if (a === null) return null;
        if (!a) return h.UNDEF;
        return h.str(/^(имя|attributename$)/.test(l) ? a.name : /^(локальное|attributelocal)/.test(l) ? a.local : /^(uri|attributenamespace)/.test(l) ? a.ns : /^(префикс|attributeprefix)/.test(l) ? a.prefix : a.value);
      }
      // Пропустить: to the end of the element read, else of the one around.
      case 'пропустить': case 'skip': {
        if (!cur) return null;
        let p = st.pos;
        if (cur.t === 'start') p = cur.end;
        else { let depth = 1; for (p++; p < st.nodes.length; p++) { const t = st.nodes[p].t; if (t === 'start') depth++; else if (t === 'end' && --depth === 0) break; else if (t === 'error') break; } }
        const bad = st.nodes.findIndex((n, i) => i > st.pos && n.t === 'error');
        if (bad >= 0 && (p === undefined || p >= bad)) h.fail(st.nodes[bad].text, h.hostNode);
        hSet(h, rec, 'pos', hNum(Math.min(p, st.nodes.length)));
        hSet(h, rec, 'attr', hNum(-1));
        return h.UNDEF;
      }
      case 'перейтиксодержимому': case 'movetocontent': {
        while (!st.nodes[st.pos] || st.nodes[st.pos].t === 'pi') { const r = xmlStep(h, rec, st); if (r === null) return null; if (!r) break; }
        hSet(h, rec, 'attr', hNum(-1));
        return xmlNodeType(st.nodes[st.pos]);
      }
      case 'найтиuriпространстваимен': case 'lookupnamespaceuri': {
        const p = hStr(args[0]);
        if (p == null) return null;
        const ns = cur && cur.map ? cur.map.get(p) : undefined;
        return ns === undefined ? h.UNDEF : h.str(ns);
      }
      default: return undefined;
    }
  },
  get(h, rec, l) {
    if (l === 'игнорироватьпробелы' || l === 'ignorewhitespace') return rec.props.get(l) || h.bool(true);
    const st = xmlState(rec);
    if (!st) return /^(типузла|nodetype|имя|name|значение|value|локальноеимя|localname|префикс|prefix|uriпространстваимен|namespaceuri|имеетимя|hasname|имеетзначение|hasvalue|этоатрибутпоумолчанию|isdefaultattribute|версияxml|xmlversion|кодировкаxml|xmlencoding|кодировкаисточника|inputencoding|базовыйuri|baseuri|автономный|standalone|язык|lang|параметры|settings|контекстпространствимен|namespacecontext)$/.test(l) ? null : undefined;
    const el = st.nodes[st.pos];
    const n = el && st.attr >= 0 ? { t: 'attr', ...el.attrs[st.attr] } : el;
    if (rec.domSteps) { const other = DOM_EXTRA.readerGet(h, rec, l, n); if (other !== undefined) return other; }
    const named = n && (n.t === 'start' || n.t === 'end' || n.t === 'attr');
    const own = !n ? '' : n.t === 'text' ? '#text' : n.name;
    switch (l) {
      case 'типузла': case 'nodetype': return xmlNodeType(n);
      case 'имя': case 'name': return h.str(own);
      case 'значение': case 'value': return h.str(n && !/^(start|end|entity)$/.test(n.t) ? n.value : '');
      case 'локальноеимя': case 'localname': return h.str(named ? n.local : own);
      case 'префикс': case 'prefix': return h.str(named ? n.prefix : '');
      case 'uriпространстваимен': case 'namespaceuri': return h.str(named ? n.ns : '');
      case 'имеетимя': case 'hasname': return h.bool(!!n && n.t !== 'text');
      case 'имеетзначение': case 'hasvalue': return h.bool(!!n && /^(text|pi|comment|cdata)$/.test(n.t));
      case 'этосимвольныеданные': case 'ischaracterdata': return h.bool(!!n && /^(text|cdata)$/.test(n.t));
      case 'этоатрибутпоумолчанию': case 'isdefaultattribute': return h.UNDEF;
      case 'версияxml': case 'xmlversion': return h.str('1.0');
      case 'кодировкаxml': case 'xmlencoding': case 'кодировкаисточника': case 'inputencoding': return h.str('UTF-8');
      case 'базовыйuri': case 'baseuri': return h.str('');
      case 'автономный': case 'standalone': return h.bool(false);
      case 'язык': case 'lang': return h.str(xmlAround(st, 'lang') || '');
      case 'пробельныесимволы': case 'space': return { k: 'enum', text: 'ПробельныеСимволыXML.' + (xmlAround(st, 'space') === 'preserve' ? 'Сохранять' : 'ПоУмолчанию') };
      case 'этопробельныесимволы': case 'iswhitespace': return h.bool(!!n && n.t === 'text' && !n.value.trim());
      case 'системныйидентификатор': case 'systemid': case 'публичныйидентификатор': case 'publicid': case 'имянотации': case 'notationname': return h.UNDEF;
      case 'параметры': case 'settings': return hostRec(h, 'ПараметрыЧтенияXML', { get: (h2, r, name) => (/^(пробельныесимволы|space)$/.test(name) ? { k: 'enum', text: 'ПробельныеСимволыXML.ПоУмолчанию' } : /^(язык|lang|версияxml|xmlversion)$/.test(name) ? h.str(/верс|vers/.test(name) ? '1.0' : '') : undefined) }, {});
      case 'контекстпространствимен': case 'namespacecontext': return hostRec(h, 'КонтекстПространствИменXML', { method: (h2, r, name, a) => (/^(найтиuriпространстваимен|lookupnamespaceuri)$/.test(name) ? XML_READER.method(h2, rec, name, a) : undefined) }, {});
      default: return undefined;
    }
  },
};

// ---------- ДокументDOM ----------
// What bsl-dom.mjs adds: XPath, the walks, HTML, the readers and the writers of nodes.
export const DOM_EXTRA = {};
// A document is one record with the box of its nodes: «<id>.<field>» of a node is a slot
// (children, attrs, parent, value); what does not change (kind, name) is in the node itself.
const DOM_TYPES = { dtd: ['ОпределениеТипаДокументаDOM', 'ОпределениеТипаДокумента'], el: ['ЭлементDOM', 'Элемент'], text: ['ТекстDOM', 'Текст'], pi: ['ИнструкцияОбработкиDOM', 'ИнструкцияОбработки'], attr: ['АтрибутDOM', 'Атрибут'], doc: ['ДокументDOM', 'Документ'], comment: ['КомментарийDOM', 'Комментарий'], cdata: ['СекцияCDATADOM', 'СекцияCDATA'], frag: ['ФрагментДокументаDOM', 'ФрагментДокумента'], ent: ['СсылкаНаСущностьDOM', 'СсылкаНаСущность'] };
const DOM_BOX = (n) => n.kind === 'el' || n.kind === 'doc' || n.kind === 'frag';
const DOM_SIZE = 'Индекс или размер отрицательный или больше допустимого значения';

function domDocument(h) {
  const rec = hostRec(h, 'ДокументDOM', DOM_NODE, {});
  rec.dom = { rec, recs: new Map(), next: 1 };
  rec.domNode = domNode(rec.dom, { kind: 'doc', name: '#document' });
  rec.dom.recs.set(rec.domNode.id, rec);
  rec.state.set(rec.domNode.id + '.children', hostRaw([]));
  return rec;
}
const domNode = (doc, node) => ({ prefix: '', local: /^(el|attr|pi)$/.test(node.kind) ? node.name : '', ns: '', ...node, doc, id: doc.next++ });
export const domGet = (n, field) => hRaw(n.doc.rec, n.id + '.' + field);
export const domSet = (h, n, field, v) => hSet(h, n.doc.rec, n.id + '.' + field, v === null ? null : hostRaw(v));
export function domRec(h, node) {
  if (!node) return h.UNDEF;
  let rec = node.doc.recs.get(node.id);
  if (!rec) {
    rec = hostRec(h, (node.doc.html && DOM_EXTRA.typeOf(node)) || DOM_TYPES[node.kind][0], DOM_NODE, {});
    rec.domNode = node;
    node.doc.recs.set(node.id, rec);
  }
  return rec;
}
export function domList(h, type, nodes, live) {
  const rec = hostRec(h, type, DOM_LIST, {});
  rec.domNodes = live || (() => nodes);
  return rec;
}

// The nodes under the reader's position to its end: false — not known.
function domBuild(h, doc, parent, nodes, from) {
  const stack = [{ node: parent, kids: [] }];
  // A comment before all the nodes is lost in 1C too.
  const beside = (nodes.comments || []).filter((c) => c.at >= from && c.at > 0);
  const comments = (i) => { while (beside.length && beside[0].at <= i) place(domNode(doc, { kind: 'comment', name: '#comment' }), beside.shift().value); };
  const place = (n, value) => {
    const top = stack[stack.length - 1];
    top.kids.push(n);
    n.doc.rec.state.set(n.id + '.parent', hostRaw(top.node));
    if (value !== undefined) n.doc.rec.state.set(n.id + '.value', hostRaw(value));
    return n;
  };
  const close = () => { const { node, kids } = stack.pop(); node.doc.rec.state.set(node.id + '.children', hostRaw(kids)); };
  for (let i = from; i < nodes.length; i++) {
    const x = nodes[i];
    if (x.t === 'error') h.fail(x.text, h.hostNode);
    comments(i);
    if (x.t === 'text') { if (!x.blank) place(domNode(doc, { kind: 'text', name: '#text' }), x.value); continue; }
    if (x.t === 'entity') { place(domNode(doc, { kind: 'text', name: '#text' }), x.value); continue; }
    if (x.t === 'comment' || x.t === 'cdata') { place(domNode(doc, { kind: x.t, name: x.name }), x.value); continue; }
    if (x.t === 'pi') { place(domNode(doc, { kind: 'pi', name: x.name }), x.value); continue; }
    if (x.t === 'end') { close(); if (stack.length === 1 && parent.kind !== 'doc') { close(); return i; } continue; }
    const el = place(domNode(doc, { kind: 'el', name: x.name, prefix: x.prefix, local: x.local, ns: x.ns }));
    const attrs = x.attrs.map((a) => {
      const n = domNode(doc, { kind: 'attr', name: a.name, prefix: a.prefix, local: a.local, ns: a.ns });
      doc.rec.state.set(n.id + '.value', hostRaw(a.value));
      doc.rec.state.set(n.id + '.parent', hostRaw(el));
      return n;
    });
    doc.rec.state.set(el.id + '.attrs', hostRaw(attrs));
    stack.push({ node: el, kids: [] });
  }
  comments(nodes.length);
  while (stack.length) close();
  return nodes.length;
}

export const DOM_BUILDER = {
  method(h, rec, l, args) {
    if (l !== 'прочитать' && l !== 'read') return undefined;
    const reader = args[0], html = DOM_EXTRA.build(h, reader);
    if (html !== undefined) return html;
    if (!reader || reader.k !== 'rec' || reader.host !== XML_READER) return null;
    const st = xmlState(reader);
    if (!st) return null;
    const doc = domDocument(h);
    const from = Math.max(0, st.pos);
    const end = domBuild(h, doc.dom, doc.domNode, st.nodes, from);
    hSet(h, reader, 'pos', hNum(Math.min(end + 1, st.nodes.length)));
    hSet(h, reader, 'attr', hNum(-1));
    return doc;
  },
};

// The text of a node and of all in it; null — not known.
export function domText(n) {
  if (!DOM_BOX(n)) return domGet(n, 'value') ?? null;
  const kids = domGet(n, 'children');
  if (!kids) return null;
  let out = '';
  for (const c of kids) { if (c.kind === 'pi' || c.kind === 'comment') continue; const t = domText(c); if (t == null) return null; out += t; }
  return out;
}
export function domAll(n, test, out = [], self = false) {
  if (self && test(n)) out.push(n);
  const kids = DOM_BOX(n) ? domGet(n, 'children') : [];
  if (!kids) throw new DomUnknown();
  for (const c of kids) domAll(c, test, out, true);
  return out;
}
export class DomUnknown extends Error {}
export const domTry = (f) => { try { return f(); } catch (e) { if (e instanceof DomUnknown) return null; throw e; } };

export const DOM_NODE = {
  get(h, rec, l) {
    const n = rec.domNode;
    const kids = () => { const k = DOM_BOX(n) ? domGet(n, 'children') : []; if (!k) throw new DomUnknown(); return k; };
    const parent = () => { const p = n.kind === 'doc' ? null : hRaw(n.doc.rec, n.id + '.parent', true); if (p === undefined) throw new DomUnknown(); return p; };
    const beside = (d) => { const p = parent(); if (!p || n.kind === 'attr') return h.UNDEF; const k = domGet(p, 'children'); if (!k) throw new DomUnknown(); return domRec(h, k[k.indexOf(n) + d]); };
    const text = (v) => (v == null ? null : h.str(v));
    return domTry(() => {
      const other = DOM_EXTRA.get(h, rec, l, n);
      if (other !== undefined) return other;
      switch (l) {
        case 'имяузла': case 'nodename': return h.str(n.name);
        case 'типузла': case 'nodetype': return { k: 'enum', text: 'ТипУзлаDOM.' + DOM_TYPES[n.kind][1] };
        // An element of no namespace has no local name.
        case 'локальноеимя': case 'localname': return h.str(n.kind === 'el' && !n.ns ? '' : n.local);
        case 'префикс': case 'prefix': return h.str(n.prefix);
        case 'uriпространстваимен': case 'namespaceuri': return h.str(n.ns);
        case 'значениеузла': case 'nodevalue': return DOM_BOX(n) || n.kind === 'pi' || n.kind === 'ent' || n.kind === 'dtd' ? h.UNDEF : text(domGet(n, 'value'));
        case 'текстовоесодержимое': case 'textcontent': return n.kind === 'doc' || n.kind === 'pi' ? h.UNDEF : text(domText(n));
        case 'родительскийузел': case 'parentnode': return n.kind === 'attr' ? h.UNDEF : domRec(h, parent());
        case 'документвладелец': case 'ownerdocument': return n.doc.rec;
        case 'кодировкаисточника': case 'inputencoding': return n.kind === 'doc' ? h.str('') : undefined;
        case 'определениетипадокумента': case 'doctype': return n.kind === 'doc' ? domRec(h, domGet(n, 'children').find((x) => x.kind === 'dtd')) : undefined;
        case 'дочерниеузлы': case 'childnodes': return domList(h, 'СписокУзловDOM', null, () => domGet(n, 'children') || (DOM_BOX(n) || n.kind === 'ent' ? null : []));
        case 'первыйдочерний': case 'firstchild': return domRec(h, kids()[0]);
        case 'последнийдочерний': case 'lastchild': return domRec(h, kids()[kids().length - 1]);
        case 'следующийсоседний': case 'nextsibling': return beside(1);
        case 'предыдущийсоседний': case 'previoussibling': return beside(-1);
        case 'элементдокумента': case 'documentelement': return n.kind === 'doc' ? domRec(h, kids().find((x) => x.kind === 'el')) : undefined;
        case 'имяэлемента': case 'tagname': return n.kind === 'el' ? h.str(n.name) : undefined;
        case 'атрибуты': case 'attributes': return n.kind === 'el' ? Object.assign(domList(h, 'КоллекцияАтрибутовDOM', null, () => domGet(n, 'attrs')), { domOwner: n }) : h.UNDEF;
        case 'имя': case 'name': return n.kind === 'attr' ? h.str(n.name) : undefined;
        case 'значение': case 'value': return n.kind === 'attr' ? text(domGet(n, 'value')) : undefined;
        case 'элементвладелец': case 'ownerelement': return n.kind === 'attr' ? domRec(h, parent()) : undefined;
        case 'данные': case 'data': return n.kind === 'text' || n.kind === 'pi' || n.kind === 'comment' || n.kind === 'cdata' ? text(domGet(n, 'value')) : undefined;
        case 'цель': case 'target': return n.kind === 'pi' ? h.str(n.name) : undefined;
        case 'указан': case 'specified': return n.kind === 'attr' ? h.bool(true) : undefined;
        case 'базовыйuri': case 'baseuri': return h.str('');
        case 'uriдокумента': case 'documenturi': return n.kind === 'doc' ? h.str('') : undefined;
        case 'версияxml': case 'xmlversion': return n.kind === 'doc' ? h.str('1.0') : undefined;
        case 'кодировкаxml': case 'xmlencoding': return n.kind === 'doc' ? h.str(n.doc.encoding || '') : undefined;
        case 'автономный': case 'xmlstandalone': case 'standalone': return n.kind === 'doc' ? h.bool(!!n.doc.standalone) : undefined;
        case 'конфигурацияdom': case 'domconfig': return n.kind === 'doc' ? hostRec(h, 'КонфигурацияДокументаDOM', {}, {}) : undefined;
        default: return undefined;
      }
    });
  },
  // Unknown fields fail, as in 1C.
  closed: true,
  set(h, rec, l, value) {
    const n = rec.domNode;
    if (domTry(() => DOM_EXTRA.set(h, rec, l, value, n))) return true;
    if (/^(текстовоесодержимое|textcontent)$/.test(l) || (/^(значение|value|значениеузла|nodevalue|данные|data)$/.test(l) && n.kind !== 'el')) {
      const t = hStr(value);
      if (n.kind === 'el') domSet(h, n, 'children', t == null ? null : t ? [domAdd(h, n, { kind: 'text', name: '#text' }, t)] : []);
      else domSet(h, n, 'value', t);
      return true;
    }
    return false;
  },
  method(h, rec, l, args) {
    const n = rec.domNode;
    const s = (i) => hStr(args[i]);
    const given = (i) => args[i] && args[i].k === 'rec' && args[i].host === DOM_NODE ? args[i].domNode : null;
    const attrs = () => { const a = domGet(n, 'attrs'); if (!a) throw new DomUnknown(); return a; };
    // (ИмяАтрибута) finds a name without a prefix; (URI, ЛокальноеИмя) any.
    const find = () => {
      if (hOk(args[1])) { const ns = s(0), name = s(1); if (ns == null || name == null) throw new DomUnknown(); return attrs().find((a) => a.ns === ns && a.local === name); }
      const name = s(0);
      if (name == null) throw new DomUnknown();
      return attrs().find((a) => a.name === name && !a.prefix);
    };
    const kids = () => { const k = domGet(n, 'children'); if (!k) throw new DomUnknown(); return k; };
    const insert = (child, before) => {
      if (!child || child.doc !== n.doc) return null;
      if (child.kind === 'frag') {
        const moved = domGet(child, 'children');
        if (!moved) return null;
        const list = kids().slice();
        list.splice(before ? list.indexOf(before) : list.length, 0, ...moved);
        domSet(h, child, 'children', []);
        domSet(h, n, 'children', list);
        for (const c of moved) domSet(h, c, 'parent', n);
        return h.UNDEF;
      }
      const old = hRaw(child.doc.rec, child.id + '.parent', true);
      if (old) domSet(h, old, 'children', (domGet(old, 'children') || []).filter((x) => x !== child));
      const list = kids().slice();
      list.splice(before ? list.indexOf(before) : list.length, 0, child);
      domSet(h, n, 'children', list);
      domSet(h, child, 'parent', n);
      return domRec(h, child);
    };
    return domTry(() => {
      const other = DOM_EXTRA.method(h, rec, l, args, n);
      if (other !== undefined) return other;
      switch (l) {
        case 'естьдочерниеузлы': case 'haschildnodes': return h.bool(kids().length > 0);
        case 'естьатрибуты': case 'hasattributes': return h.bool(n.kind === 'el' && attrs().length > 0);
        case 'получитьатрибут': case 'getattribute': { const a = find(); if (!a) return h.UNDEF; const v = domGet(a, 'value'); return v == null ? null : h.str(v); }
        case 'естьатрибут': case 'hasattribute': return h.bool(!!find());
        case 'получитьузелатрибута': case 'getattributenode': return domRec(h, find());
        case 'получитьэлементыпоимени': case 'getelementbytagname': case 'getelementsbytagname': {
          const two = hOk(args[1]);
          const name = two ? s(1) : s(0);
          if (name == null || (two && s(0) == null)) return null;
          // The namespace is asked for, and not looked at.
          const list = domAll(n, (x) => x.kind === 'el' && (two ? name === '*' || x.local === name : name === '*' || x.name === name || x.local === name));
          return domList(h, 'СписокЭлементовDOM', list);
        }
        case 'установитьатрибут': case 'setattribute': {
          const two = hOk(args[2]);
          const ns = two ? s(0) : '', name = two ? s(1) : s(0), value = two ? s(2) : s(1);
          if (name == null || value == null || ns == null) { domSet(h, n, 'attrs', null); return null; }
          const local = name.replace(/^.*:/, '');
          const a = attrs().find((x) => (two ? x.ns === ns && x.local === local : x.name === name));
          if (a) domSet(h, a, 'value', value);
          else domSet(h, n, 'attrs', [...attrs(), domAdd(h, n, { kind: 'attr', name, local, prefix: name.includes(':') ? name.split(':')[0] : '', ns }, value)]);
          return h.UNDEF;
        }
        case 'удалитьатрибут': case 'removeattribute': { const a = find(); if (a) domSet(h, n, 'attrs', attrs().filter((x) => x !== a)); return h.UNDEF; }
        case 'добавитьдочерний': case 'appendchild': return insert(given(0), null);
        case 'вставитьперед': case 'insertbefore': return insert(given(0), given(1));
        case 'удалитьдочерний': case 'removechild': {
          const c = given(0);
          if (!c || !kids().includes(c)) return null;
          domSet(h, n, 'children', kids().filter((x) => x !== c));
          domSet(h, c, 'parent', false);
          return domRec(h, c);
        }
        case 'создатьэлемент': case 'createelement': {
          if (n.kind !== 'doc') return undefined;
          const two = hOk(args[1]);
          const ns = two ? s(0) : '', name = two ? s(1) : s(0);
          if (ns == null || name == null) return null;
          if (!domNamed(name)) h.fail(DOM_BAD_NAME, h.hostNode);
          return domRec(h, domAdd(h, null, { kind: 'el', name, local: name.replace(/^.*:/, ''), prefix: name.includes(':') ? name.split(':')[0] : '', ns, doc: n.doc }));
        }
        case 'создатьатрибут': case 'createattribute': {
          if (n.kind !== 'doc') return undefined;
          const two = hOk(args[1]), ns = two ? s(0) : '', name = two ? s(1) : s(0);
          if (ns == null || name == null) return null;
          if (!domNamed(name)) h.fail(DOM_BAD_NAME, h.hostNode);
          return domRec(h, domAdd(h, null, { kind: 'attr', name, local: name.replace(/^.*:/, ''), prefix: name.includes(':') ? name.split(':')[0] : '', ns, doc: n.doc }, ''));
        }
        case 'создатьсекциюcdata': case 'createcdatasection': return n.kind !== 'doc' ? undefined : s(0) == null ? null : domRec(h, domAdd(h, null, { kind: 'cdata', name: '#cdata-section', doc: n.doc }, s(0)));
        case 'создатьинструкциюобработки': case 'createprocessinginstruction': if (n.kind !== 'doc') return undefined; if (s(0) == null || s(1) == null) return null; if (!domNamed(s(0))) h.fail(DOM_BAD_NAME, h.hostNode); return domRec(h, domAdd(h, null, { kind: 'pi', name: s(0), doc: n.doc }, s(1)));
        case 'создатьссылкунасущность': case 'createentityreference': return n.kind !== 'doc' ? undefined : s(0) == null ? null : domRec(h, domAdd(h, null, { kind: 'ent', name: s(0), doc: n.doc }));
        case 'создатьфрагментдокумента': case 'createdocumentfragment': return n.kind !== 'doc' ? undefined : domRec(h, domAdd(h, null, { kind: 'frag', name: '#document-fragment', doc: n.doc }));
        case 'создатьразыменовательпи': case 'creatensresolver': return n.kind !== 'doc' ? undefined : domResolver(h, [args[0] && args[0].host === DOM_NODE ? args[0] : rec]);
        case 'найтипрефикс': case 'lookupprefix': { const uri = s(0); if (uri == null) return null; const p = domPrefix(n, uri); return p == null ? h.UNDEF : h.str(p); }
        case 'найтиuriпространстваимен': case 'lookupnamespaceuri': { const p = s(0); if (p == null) return null; const uri = domSpace(n, p); return uri == null ? h.UNDEF : h.str(uri); }
        case 'пространствоименпоумолчанию': case 'isdefaultnamespace': return s(0) == null ? null : h.bool((domSpace(n, '') || '') === s(0));
        case 'получитьсоответствияпространствимен': case 'getnamespacemappings': return n.kind !== 'el' ? null : h.structOf(attrs().filter((a) => a.ns === XML_NS).map((a) => { const v = domGet(a, 'value'); if (v == null) throw new DomUnknown(); return [h.str(a.prefix ? a.local : ''), h.str(v)]; }), true);
        case 'установитьсоответствиепространстваимен': case 'setnamespacemapping': {
          const p = s(0), uri = s(1);
          if (n.kind !== 'el') return undefined;
          if (p == null || uri == null) return null;
          const old = attrs().find((a) => a.ns === XML_NS && (a.prefix ? a.local : '') === p);
          if (old) { domSet(h, old, 'value', uri); return h.UNDEF; }
          const a = domAdd(h, n, { kind: 'attr', name: p ? 'xmlns:' + p : 'xmlns', local: p || 'xmlns', prefix: p ? 'xmlns' : '', ns: XML_NS }, uri);
          domSet(h, n, 'attrs', [...attrs().filter((x) => x.ns === XML_NS), a, ...attrs().filter((x) => x.ns !== XML_NS)]);
          return domRec(h, a);
        }
        case 'установитьпользовательскиеданные': case 'setuserdata': case 'получитьпользовательскиеданные': case 'getuserdata': {
          const key = s(0), held = domGet(n, 'data') || new Map();
          if (key == null) return null;
          if (/^(установить|set)/.test(l)) domSet(h, n, 'data', new Map(held).set(key, h.force(args[1])));
          return held.get(key) || h.UNDEF;
        }
        case 'узелидентичен': case 'issamenode': return given(0) ? h.bool(given(0) === n) : null;
        case 'узелравен': case 'isequalnode': return given(0) ? h.bool(domSame(n, given(0))) : null;
        case 'сравнитьпозициювдокументе': case 'comparedocumentposition': {
          const o = given(0);
          if (!o || o.doc !== n.doc) return null;
          const line = (x) => { const out = [x]; for (let p = x; p.kind !== 'doc' && (p = hRaw(p.doc.rec, p.id + '.parent', true));) out.unshift(p); return out; };
          const a = line(n), b = line(o);
          let i = 0;
          while (i < a.length && a[i] === b[i]) i++;
          if (i === a.length || i === b.length) return h.UNDEF;
          const list = i && domGet(a[i - 1], 'children');
          if (!list || !list.includes(a[i]) || !list.includes(b[i])) return null;
          return { k: 'enum', text: 'ПозицияВДокументеDOM.' + (list.indexOf(a[i]) < list.indexOf(b[i]) ? 'Следует' : 'Предшествует') };
        }
        case 'клонироватьузел': case 'clonenode': {
          const deep = args[0] && h.force(args[0]);
          if (!deep || deep.k !== 'bool') return null;
          if (n.kind === 'doc') {
            const made = domDocument(h);
            Object.assign(made.dom, { encoding: n.doc.encoding, standalone: n.doc.standalone });
            if (deep.v) domSet(h, made.domNode, 'children', kids().map((c) => domCopy(h, made.dom, c, made.domNode, true)));
            return made;
          }
          const copy = domCopy(h, n.doc, n, null, deep.v);
          if (deep.v && copy.kind === 'el' && copy.ns && !domGet(copy, 'attrs').some((a) => a.ns === XML_NS && (a.prefix ? a.local : '') === copy.prefix)) {
            domSet(h, copy, 'attrs', [domAdd(h, copy, { kind: 'attr', name: copy.prefix ? 'xmlns:' + copy.prefix : 'xmlns', local: copy.prefix || 'xmlns', prefix: copy.prefix ? 'xmlns' : '', ns: XML_NS }, copy.ns), ...domGet(copy, 'attrs')]);
          }
          return domRec(h, copy);
        }
        case 'заменитьдочерний': case 'replacechild': {
          const c = given(0), old = given(1);
          if (!c || !old) return null;
          if (!kids().includes(old)) h.fail('Узел не найден', h.hostNode);
          if (c === old) return domRec(h, old);
          if (insert(c, old) === null) return null;
          domSet(h, n, 'children', kids().filter((x) => x !== old));
          domSet(h, old, 'parent', false);
          return domRec(h, old);
        }
        case 'установитьузелатрибута': case 'setattributenode': {
          const a = given(0);
          if (!a || a.kind !== 'attr' || a.doc !== n.doc) return null;
          const old = attrs().find((x) => x.name === a.name && x.ns === a.ns);
          domSet(h, n, 'attrs', old ? attrs().map((x) => (x === old ? a : x)) : [...attrs(), a]);
          if (old && old !== a) domSet(h, old, 'parent', false);
          domSet(h, a, 'parent', n);
          return old ? domRec(h, old) : h.UNDEF;
        }
        case 'удалитьузелатрибута': case 'removeattributenode': {
          const a = given(0);
          if (!a || !attrs().includes(a)) return null;
          domSet(h, n, 'attrs', attrs().filter((x) => x !== a));
          domSet(h, a, 'parent', false);
          return domRec(h, a);
        }
        case 'установитьатрибутидентификатор': case 'setidattribute': {
          const two = args.length > 2, a = two ? attrs().find((x) => x.ns === s(0) && x.local === s(1)) : attrs().find((x) => x.name === s(0)), on = h.force(args[two ? 2 : 1]);
          if (!on || on.k !== 'bool') return null;
          if (a) domSet(h, a, 'id', on.v);
          return h.UNDEF;
        }
        case 'получитьэлементпоидентификатору': case 'getelementbyid': {
          const id = s(0);
          if (n.kind !== 'doc') return undefined;
          return id == null ? null : domRec(h, domAll(n, (x) => x.kind === 'el' && domGet(x, 'attrs').some((a) => domGet(a, 'id') && domGet(a, 'value') === id))[0]);
        }
        case 'нормализовать': case 'normalize': case 'нормализоватьдокумент': case 'normalizedocument': {
          const go = (x) => {
            if (!DOM_BOX(x)) return;
            const out = [], list = domGet(x, 'children');
            if (!list) throw new DomUnknown();
            for (const c of list) {
              const last = out[out.length - 1];
              if (c.kind === 'text') { const v = domGet(c, 'value'); if (v == null) throw new DomUnknown(); if (!v) continue; if (last && last.kind === 'text') { domSet(h, last, 'value', domGet(last, 'value') + v); domSet(h, c, 'parent', false); continue; } }
              out.push(c);
              go(c);
            }
            if (out.length < list.length) domSet(h, x, 'children', out);
          };
          go(n);
          return h.UNDEF;
        }
        case 'переименоватьузел': case 'renamenode': {
          const x = given(0), ns = s(1), name = s(2);
          if (!x || ns == null || name == null || x.doc !== n.doc) return null;
          Object.assign(x, { ns, name, local: name.replace(/^.*:/, ''), prefix: name.includes(':') ? name.split(':')[0] : '' });
          return domRec(h, x);
        }
        case 'добавитьданные': case 'appenddata': case 'вставитьданные': case 'insertdata': case 'удалитьданные': case 'deletedata': case 'заменитьданные': case 'replacedata': case 'разделитьтекст': case 'splittext': {
          if (!/^(text|cdata|comment)$/.test(n.kind)) return undefined;
          const v = domGet(n, 'value'), num = (i) => { const x = args[i] && h.force(args[i]); return x && x.k === 'num' ? Math.trunc(Number(x.v)) : null; };
          if (v == null) return null;
          const put = (at, count, add) => {
            if (at == null || count == null || add == null) { domSet(h, n, 'value', null); return null; }
            if (at < 0 || at > v.length || count < 0) h.fail(DOM_SIZE, h.hostNode);
            domSet(h, n, 'value', v.slice(0, at) + add + v.slice(at + count));
            return h.UNDEF;
          };
          if (/^(добавить|append)/.test(l)) return put(v.length, 0, s(0));
          if (/^(вставить|insert)/.test(l)) return put(num(0), 0, s(1));
          if (/^(удалить|delete)/.test(l)) return put(num(0), num(1), '');
          if (/^(заменить|replace)/.test(l)) return put(num(0), num(1), s(2));
          const at = num(0), p = hRaw(n.doc.rec, n.id + '.parent', true);
          if (at == null || n.kind === 'comment') return null;
          if (at < 0 || at >= v.length) h.fail(DOM_SIZE, h.hostNode);
          domSet(h, n, 'value', v.slice(0, at));
          const rest = domAdd(h, null, { kind: n.kind, name: n.name, doc: n.doc }, v.slice(at));
          if (p) { const list = domGet(p, 'children').slice(); list.splice(list.indexOf(n) + 1, 0, rest); domSet(h, p, 'children', list); domSet(h, rest, 'parent', p); }
          return h.UNDEF;
        }
        case 'создатьтекстовыйузел': case 'createtextnode': return n.kind !== 'doc' ? undefined : s(0) == null ? null : domRec(h, domAdd(h, null, { kind: 'text', name: '#text', doc: n.doc }, s(0)));
        case 'создатькомментарий': case 'createcomment': return n.kind !== 'doc' ? undefined : s(0) == null ? null : domRec(h, domAdd(h, null, { kind: 'comment', name: '#comment', doc: n.doc }, s(0)));
        default: return undefined;
      }
    });
  },
};
// A node made by the code: its slots are written as born ones.
export function domAdd(h, parent, node, value) {
  const doc = parent ? parent.doc : node.doc;
  const n = domNode(doc, node);
  domSet(h, n, 'parent', parent || false);
  if (value !== undefined) domSet(h, n, 'value', value);
  if (DOM_BOX(n)) { domSet(h, n, 'children', []); if (n.kind === 'el') domSet(h, n, 'attrs', []); }
  return n;
}
const DOM_BAD_NAME = 'Указан неправильный или недопустимый символ XML';
const domNamed = (name) => { XML_NAME.lastIndex = 0; const m = XML_NAME.exec(name); return !!m && m[0] === name; };
// A copy of a node; not deep, an element has only its name without the prefix.
function domCopy(h, doc, n, parent, deep) {
  const plain = n.kind === 'el' && !deep, { kind, name, prefix, local, ns } = n;
  const copy = domAdd(h, null, { kind, name: plain ? local : name, prefix: plain ? '' : prefix, local, ns: plain ? '' : ns, doc }, DOM_BOX(n) ? undefined : domGet(n, 'value') ?? null);
  if (parent) domSet(h, copy, 'parent', parent);
  if (deep && DOM_BOX(n)) {
    const kids = domGet(n, 'children'), attrs = n.kind === 'el' ? domGet(n, 'attrs') : [];
    if (!kids || !attrs) throw new DomUnknown();
    domSet(h, copy, 'children', kids.map((c) => domCopy(h, doc, c, copy, true)));
    if (attrs.length) domSet(h, copy, 'attrs', attrs.map((a) => domCopy(h, doc, a, copy, true)));
  }
  return copy;
}
function domSame(a, b) {
  if (a === b) return true;
  if (a.kind !== b.kind || a.name !== b.name || a.ns !== b.ns) return false;
  const value = (x, field) => { const v = domGet(x, field); if (v == null) throw new DomUnknown(); return v; };
  if (!DOM_BOX(a)) return a.kind === 'ent' || value(a, 'value') === value(b, 'value');
  if (a.kind === 'el') { const x = value(a, 'attrs'), y = value(b, 'attrs'); if (x.length !== y.length || x.some((q) => !y.some((w) => domSame(q, w)))) return false; }
  const x = value(a, 'children'), y = value(b, 'children');
  return x.length === y.length && x.every((q, i) => domSame(q, y[i]));
}
// The namespaces seen from a node: those declared in it and around it; a document looks from its element.
function domSpaces(n, test) {
  let at = n.kind === 'doc' ? (domGet(n, 'children') || []).find((c) => c.kind === 'el') : n;
  for (; at && at.kind !== 'doc'; at = hRaw(at.doc.rec, at.id + '.parent', true)) {
    if (at.kind !== 'el') continue;
    const attrs = domGet(at, 'attrs');
    if (!attrs) throw new DomUnknown();
    for (const a of attrs) if (a.ns === XML_NS) { const v = domGet(a, 'value'); if (v == null) throw new DomUnknown(); const r = test(a.prefix ? a.local : '', v); if (r !== undefined) return r; }
    if (at.ns) { const r = test(at.prefix, at.ns); if (r !== undefined) return r; }
  }
  return null;
}
const domPrefix = (n, uri) => (uri === XML_NS ? 'xmlns' : uri === XML_LANG_NS ? 'xml' : !uri ? null : domSpaces(n, (p, v) => (v === uri && p ? p : undefined)));
const domSpace = (n, prefix) => (prefix === 'xmlns' ? XML_NS : prefix === 'xml' ? XML_LANG_NS : domSpaces(n, (p, v) => (p === prefix ? v : undefined)));

const DOM_LIST = {
  items(h, rec) { const list = rec.domNodes(); return list ? list.map((n) => domRec(h, n)) : null; },
  outOfRange: 'Индекс находится за границами массива',
  method(h, rec, l, args) {
    const list = rec.domNodes();
    if (!list) return null;
    if (l === 'количество' || l === 'count') return h.num(list.length);
    if (l === 'элемент' || l === 'item') return args[0] && args[0].k === 'num' ? domRec(h, list[args[0].v]) : null;
    if (l === 'получитьименованныйэлемент' || l === 'getnameditem') {
      if (hStr(args[0]) == null) return null;
      return domRec(h, hOk(args[1]) ? list.find((a) => a.ns === args[0].v && a.local === hStr(args[1])) : list.find((a) => a.name === args[0].v && !a.prefix));
    }
    if (l === 'удалитьименованныйэлемент' || l === 'removenameditem') {
      const owner = rec.domOwner, name = hStr(args[0]);
      if (!owner || name == null) return null;
      const a = hOk(args[1]) ? list.find((x) => x.ns === name && x.local === hStr(args[1])) : list.find((x) => x.name === name);
      if (!a) return null;
      domSet(h, owner, 'attrs', list.filter((x) => x !== a));
      domSet(h, a, 'parent', false);
      return domRec(h, a);
    }
    if (l === 'установитьименованныйэлемент' || l === 'setnameditem') return rec.domOwner ? DOM_NODE.method(h, domRec(h, rec.domOwner), 'установитьузелатрибута', args) : null;
    return undefined;
  },
};
export const DOM_RESOLVER = {
  method(h, rec, l, args) {
    if (l !== 'найтиuriпространстваимен' && l !== 'lookupnamespaceuri') return undefined;
    const p = hStr(args[0]), uri = p != null && rec.domMap ? rec.domMap.get(p) : null;
    return p == null || !rec.domMap || uri === null ? null : uri === undefined ? h.UNDEF : h.str(uri);
  },
};
export function domResolver(h, args) {
  const rec = hostRec(h, 'РазыменовательПространствИменDOM', DOM_RESOLVER, {});
  const x = args[0];
  if (x && x.k === 'rec' && x.host === DOM_NODE) {
    rec.domMap = new Map();
    const root = x.domNode.kind === 'doc' ? (domGet(x.domNode, 'children') || []).find((n) => n.kind === 'el') : x.domNode;
    for (const a of (root && domGet(root, 'attrs')) || []) if (a.ns === XML_NS && a.prefix) rec.domMap.set(a.local, domGet(a, 'value'));
  } else if (hStr(x) != null && hStr(args[1]) != null) rec.domMap = new Map([[x.v, args[1].v]]);
  else if (x && x.k === 'struct') { rec.domMap = new Map(); for (const f of x.map.values()) { const v = h.force(f.value); if (v.k === 'str') rec.domMap.set(f.name, v.v); } }
  return rec;
}

// ---------- ЗаписьDOM ----------
export const XML_ESC = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const XML_ESC_ATTR = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
// A node written by the steps of ЗаписьXML: the namespaces it needs and has not around are declared.
function domWrite(w, n) {
  if (n.kind === 'dtd') return w.doctype(n.name, n.publicId, n.publicId == null ? n.systemId : null);
  if (n.kind !== 'el') {
    const v = n.kind === 'ent' ? '' : domGet(n, 'value');
    if (v == null) throw new DomUnknown();
    return n.kind === 'text' ? w.text(v) : n.kind === 'cdata' ? w.cdata(v) : n.kind === 'comment' ? w.comment(v) : n.kind === 'pi' ? w.instruction(n.name, v) : w.entity(n.name);
  }
  const attrs = domGet(n, 'attrs'), kids = domGet(n, 'children');
  if (!attrs || !kids) throw new DomUnknown();
  const value = (a) => { const v = domGet(a, 'value'); if (v == null) throw new DomUnknown(); return v; };
  w.start(n.name, '', true);
  for (const a of attrs) if (a.ns === XML_NS) w.mapping(a.prefix ? a.local : '', value(a));
  const need = (p, uri) => { if (uri && uri !== XML_LANG_NS && w.scope(p) !== uri) w.mapping(p, uri); };
  need(n.prefix, n.ns);
  for (const a of attrs) if (a.ns !== XML_NS) { if (a.prefix) need(a.prefix, a.ns); w.attribute(a.name, '', value(a)); }
  for (const c of kids) domWrite(w, c);
  w.end();
  return undefined;
}
export const DOM_WRITER = {
  method(h, rec, l, args) {
    if (l !== 'записать' && l !== 'write') return undefined;
    const [d, w] = args;
    if (!d || d.host !== DOM_NODE || !w || w.k !== 'rec') return null;
    const n = d.domNode;
    const html = DOM_EXTRA.write(h, n, w);
    if (html !== undefined) return html;
    if (n.kind === 'attr' || n.kind === 'frag') return null;
    const r = xmlWriting(w, (steps) => {
      try {
        if (n.kind !== 'doc') return domWrite(steps, n);
        const kids = domGet(n, 'children');
        if (!kids) throw new DomUnknown();
        if (!n.doc.html) steps.declaration();
        for (const c of kids) domWrite(steps, c);
        return undefined;
      } catch (e) { if (!(e instanceof DomUnknown)) throw e; w.xmlOut = null; return null; }
    });
    if (r && r.k === 'error') h.fail(r.text, h.hostNode);
    return r && r.k === 'error' ? null : h.UNDEF;
  },
};
// ЗаписатьТекущий: the node the reader is at — an element with its attributes, its end, a text or an attribute.
export function xmlWriteCurrent(h, rec, reader) {
  if (!reader || reader.host !== XML_READER) { rec.xmlOut = null; return null; }
  return xmlWriting(rec, (w) => {
    const st = xmlState(reader), n = st && st.nodes[st.pos];
    if (!st) { rec.xmlOut = null; return null; }
    if (!n) return undefined;
    const attribute = (a) => {
      if (a.ns === XML_NS) return w.mapping(a.prefix ? a.local : '', a.value);
      if (a.prefix && a.ns !== XML_LANG_NS && w.prefixOf(a.ns, true) == null) w.mapping(a.prefix, a.ns);
      return w.attribute(a.local, a.ns, a.value);
    };
    if (st.attr >= 0) return attribute(n.attrs[st.attr]);
    if (n.t === 'start') { w.start(n.local, n.ns); n.attrs.forEach(attribute); return undefined; }
    return n.t === 'end' ? w.end() : n.t === 'text' ? w.text(n.value) : n.t === 'pi' ? w.instruction(n.name, n.value) : n.t === 'entity' ? w.entity(n.name) : undefined;
  });
}
export const newDomDocument = domDocument;

// ---------- СериализаторXDTO of plain values ----------
const xdtoDate = (d) => d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) + 'T' + d.slice(8, 10) + ':' + d.slice(10, 12) + ':' + d.slice(12, 14);
const XDTO_TYPES = { 'строка': 'xs:string', 'число': 'xs:decimal', 'булево': 'xs:boolean', 'дата': 'xs:dateTime' };
const XML_CFG = 'http://v8.1c.ru/8.1/data/enterprise/current-config';
// Types of references as the serializer names them (CatalogRef.Валюты) and back.
const XDTO_REFS = { СправочникСсылка: 'CatalogRef', ДокументСсылка: 'DocumentRef', ПеречислениеСсылка: 'EnumRef', ПланВидовХарактеристикСсылка: 'ChartOfCharacteristicTypesRef', ПланСчетовСсылка: 'ChartOfAccountsRef',
  ПланВидовРасчетаСсылка: 'ChartOfCalculationTypesRef', ПланОбменаСсылка: 'ExchangePlanRef', БизнесПроцессСсылка: 'BusinessProcessRef', ЗадачаСсылка: 'TaskRef' };
const xdtoRefType = (name) => { const m = /^(\p{L}+)\.([\p{L}\d_]+)$/u.exec(String(name)); return m && XDTO_REFS[m[1]] ? XDTO_REFS[m[1]] + '.' + m[2] : null; };
const xdtoRefName = (type) => { const at = type.indexOf('.'), ru = Object.keys(XDTO_REFS).find((k) => XDTO_REFS[k] === type.slice(0, at)); return ru ? ru + type.slice(at) : null; };
// { type, text } of a value with a text, { type, lines } of a collection; cfg — a type of the configuration, of — the type a Type
// holds; null — not written here. depth: of the element that holds the value, the prefixes are named by it (checked in 1C 8.3.27).
function xdtoBody(h, value, pre, depth) {
  const v = h.force(value);
  switch (v.k) {
    case 'str': return { type: 'xs:string', text: XML_ESC(v.v) };
    case 'num': return { type: 'xs:decimal', text: h.numText(v) };
    case 'bool': return { type: 'xs:boolean', text: v.v ? 'true' : 'false' };
    case 'date': return { type: 'xs:dateTime', text: xdtoDate(v.v) };
    case 'null': return { type: 'Null', text: '' };
    case 'undef': return v.empty || v.mock ? null : { nil: true };
    case 'type': { const t = XDTO_TYPES[String(v.name).toLowerCase()], ref = t ? null : xdtoRefType(v.name); return t ? { type: 'Type', text: t } : ref && { type: 'Type', text: ref, of: true }; }
    case 'typedesc': { const lines = xdtoTypes(h, v, pre, depth); return lines && { type: 'TypeDescription', lines }; }
    case 'mdenum': {
      if (v.mock) return null;
      const name = refTypeOf(v.text), type = name && xdtoRefType(name), empty = /\.(ПустаяСсылка|EmptyRef)$/i.test(v.text);
      if (!type) return null;
      const text = type.startsWith('EnumRef.') ? (empty ? '' : v.text.split('.').pop()) : refId(h.mocks, v.text);
      return text == null ? null : { type, cfg: true, text };
    }
    case 'rec':
      if (v.uuid) return { type: 'UUID', text: v.uuid };
      if (v.type === 'ХранилищеЗначения') { const b = storageBytes(h, v); return b && { type: 'ValueStorage', text: binBase64(b, true).replace(/\r/g, '') }; }
      if (v.bytes && !v.buffer) return { type: 'xs:base64Binary', text: h.base64(v.bytes) };
      return null;
    case 'array': {
      if (v.openList || v.conds.some(Boolean)) return null;
      if (v.valueTable) return xdtoTable(h, v, pre, depth);
      if (v.valueList) return xdtoList(h, v, pre, depth);
      if (v.tabular || v.treeRows) return null;
      const lines = [];
      for (const x of v.items) { const e = xdtoElement(h, x, pre + 'Value', pre, depth + 1); if (!e) return null; lines.push(...e); }
      return { type: v.fixed ? 'FixedArray' : 'Array', lines };
    }
    case 'struct': {
      if (v.open || v.columns || v.dcsType || v.ofData) return null;
      const lines = [];
      for (const f of mapFields(v)) {
        const value2 = xdtoElement(h, f.value, pre + 'Value', pre, depth + 2);
        if (!value2) return null;
        if (v.isMap) {
          const key = xdtoElement(h, f.key || h.str(f.name), pre + 'Key', pre, depth + 2);
          if (!key) return null;
          lines.push('<' + pre + 'pair>', ...[...key, ...value2].map((x) => '\t' + x), '</' + pre + 'pair>');
        } else lines.push('<' + pre + 'Property name="' + XML_ESC_ATTR(f.name) + '">', ...value2.map((x) => '\t' + x), '</' + pre + 'Property>');
      }
      return { type: (v.fixed ? 'Fixed' : '') + (v.isMap ? 'Map' : 'Structure'), lines };
    }
    default: return null;
  }
}
const xdtoTag = (pre, name, text) => '<' + pre + name + '>' + text + '</' + pre + name + '>';
// The types and the qualifiers of ОписаниеТипов; null: a type not named here.
function xdtoTypes(h, td, pre, depth) {
  const types = h.a.typesOf(td), q = td.q || {}, lines = [], has = (t) => types.some((x) => x.toLowerCase() === t);
  if (td.widthless) return null;
  for (const t of types) {
    const plain = XDTO_TYPES[t.toLowerCase()], ref = plain ? null : xdtoRefType(t), p = 'd' + (depth + 1) + 'p1';
    if (!plain && !ref) return null;
    lines.push(plain ? xdtoTag(pre, 'Type', plain) : '<' + pre + 'Type xmlns:' + p + '="' + XML_CFG + '">' + p + ':' + ref + '</' + pre + 'Type>');
  }
  const group = (name, parts) => lines.push('<' + pre + name + '>', ...parts.map(([n, t]) => '\t' + xdtoTag(pre, n, t)), '</' + pre + name + '>');
  if (has('число')) { const n = q.num || {}; group('NumberQualifiers', [['Digits', n.digits || 0], ['FractionDigits', n.frac || 0], ['AllowedSign', n.nonNegative ? 'Nonnegative' : 'Any']]); }
  if (has('строка')) { const s = q.str || {}; group('StringQualifiers', [['Length', s.length || 0], ['AllowedLength', s.fixed && s.length ? 'Fixed' : 'Variable']]); }
  if (has('дата')) group('DateQualifiers', [['DateFractions', q.date || 'DateTime']]);
  return lines;
}
// A value table: a cell of a column with one type is written without the type.
function xdtoTable(h, t, pre, depth) {
  const keys = [...t.columns.keys()], types = t.columnTypes || new Map(), titles = t.columnTitles || new Map(), lines = [], one = new Map();
  if (keys.includes('*')) return null;
  for (const c of keys) {
    const td = types.get(c) && h.force(types.get(c)), kinds = td && td.k === 'typedesc' ? xdtoTypes(h, td, pre, depth + 2) : td ? null : [], title = titles.get(c);
    if (!kinds) return null;
    if (td && td.types.length === 1) one.set(c, XDTO_TYPES[td.types[0].toLowerCase()] || xdtoRefType(td.types[0]));
    lines.push('<' + pre + 'column>', '\t<' + pre + 'Name xsi:type="xs:string">' + ((t.columnNames && t.columnNames.get(c)) || c) + '</' + pre + 'Name>',
      ...(kinds.length ? ['\t<' + pre + 'ValueType>', ...kinds.map((x) => '\t\t' + x), '\t</' + pre + 'ValueType>'] : ['\t<' + pre + 'ValueType/>']));
    if (title) { const text = typeof title === 'string' ? title : (h.force(title) || {}).v; if (typeof text !== 'string') return null; if (text) lines.push('\t' + xdtoTag(pre, 'Title', XML_ESC(text))); }
    lines.push('</' + pre + 'column>');
  }
  for (const row of t.items) {
    const cells = keys.map((c) => xdtoElement(h, row.map.get(c) ? row.map.get(c).value : h.UNDEF, pre + 'Value', pre, depth + 2, one.get(c)));
    if (cells.includes(null)) return null;
    lines.push('<' + pre + 'row>', ...cells.flat().map((x) => '\t' + x), '</' + pre + 'row>');
  }
  return { type: 'ValueTable', lines };
}
function xdtoList(h, v, pre, depth) {
  const td = v.valueType && h.force(v.valueType), types = !td || td.k === 'undef' ? [] : td.k === 'typedesc' ? xdtoTypes(h, td, pre, depth + 1) : null;
  if (!types) return null;
  const lines = [...(types.length ? ['<' + pre + 'valueType>', ...types.map((x) => '\t' + x), '</' + pre + 'valueType>'] : ['<' + pre + 'valueType/>']), '<' + pre + 'lastId xsi:type="xs:decimal">' + (v.items.length - 1) + '</' + pre + 'lastId>'];
  for (const [i, x] of v.items.entries()) {
    const f = (k) => (x.map.get(k) ? h.force(x.map.get(k).value) : h.UNDEF);
    const value = xdtoElement(h, f('значение'), pre + 'value', pre, depth + 2), text = f('представление'), mark = f('пометка');
    if (!value || text.k !== 'str' || !['undef', 'bool'].includes(mark.k)) return null;
    lines.push('<' + pre + 'item>', ...value.map((y) => '\t' + y), ...(text.v ? ['\t' + xdtoTag(pre, 'presentation', XML_ESC(text.v))] : []), ...(mark.k === 'bool' && mark.v ? ['\t' + xdtoTag(pre, 'checkState', 1)] : []),
      '\t<' + pre + 'id xsi:type="xs:decimal">' + i + '</' + pre + 'id>', '</' + pre + 'item>');
  }
  return v.items.length ? { type: 'ValueListType', lines } : null;
}
// single: the type the column has — the value is written without it.
function xdtoElement(h, value, tag, pre, depth, single = null) {
  const b = xdtoBody(h, value, pre, depth), p = 'd' + depth + 'p1';
  if (!b) return null;
  if (b.nil) return ['<' + tag + ' xsi:nil="true"/>'];
  if (b.of) return ['<' + tag + ' xmlns:' + p + '="' + XML_CFG + '" xsi:type="' + pre + b.type + '">' + p + ':' + b.text + '</' + tag + '>'];
  if (single && single === b.type) return xdtoWrap(tag, '', b);
  return xdtoWrap(tag, b.cfg ? ' xmlns:' + p + '="' + XML_CFG + '" xsi:type="' + p + ':' + b.type + '"' : ' xsi:type="' + (b.type.startsWith('xs:') ? '' : pre) + b.type + '"', b);
}
function xdtoWrap(tag, attrs, b) {
  if (b.lines ? !b.lines.length : b.text === '') return ['<' + tag + attrs + '/>'];
  if (b.lines) return ['<' + tag + attrs + '>', ...b.lines.map((x) => '\t' + x), '</' + tag + '>'];
  return ['<' + tag + attrs + '>' + b.text + '</' + tag + '>'];
}
function xdtoWrite(h, w, value, args) {
  const isType = (x) => x && x.k === 'enum' && /^НазначениеТипаXML\.|^XMLTypeAssignment\./i.test(x.text);
  const rest = args.filter(hOk);
  const explicit = rest.filter(isType).some((x) => /\.(Явное|Explicit)$/i.test(x.text));
  const names = rest.filter((x) => !isType(x)), depth = (w.xmlStack || []).length + 1, p = 'd' + depth + 'p1';
  if (names.some((x) => x.k !== 'str') || names.length > 2) return null;
  const xs = ' xmlns:xs="' + XML_XS + '"', xsi = ' xmlns:xsi="' + XML_XSI + '"', cfg = (n) => ' xmlns:d' + depth + 'p' + n + '="' + XML_CFG + '"';
  const plain = xdtoBody(h, value, '', depth);
  if (!plain) return null;
  if (!names.length) {
    if (plain.nil) return ['<Undefined xmlns=""' + xs + xsi + ' xsi:nil="true"/>'];
    const isXs = plain.type.startsWith('xs:');
    const tag = plain.type.replace(/^xs:/, '');
    return xdtoWrap(tag, ' xmlns="' + (isXs ? XML_XS : plain.cfg ? XML_CFG : XML_CORE) + '"' + (plain.of ? cfg(1) : '') + (isXs ? '' : xs) + xsi + (explicit ? ' xsi:type="' + tag + '"' : ''), plain.of ? { ...plain, text: p + ':' + plain.text } : plain);
  }
  const tag = names[0].v, ns = names[1] ? names[1].v : '';
  if (plain.nil) return ['<' + tag + ' xmlns="' + XML_ESC_ATTR(ns) + '"' + xs + xsi + ' xsi:nil="true"/>'];
  if (plain.type.startsWith('xs:')) return xdtoWrap(tag, ' xmlns="' + XML_ESC_ATTR(ns) + '"' + xs + xsi + (explicit ? ' xsi:type="' + plain.type + '"' : ''), plain);
  if (!explicit) return null;
  if (plain.cfg) return xdtoWrap(tag, ' xmlns="' + XML_ESC_ATTR(ns) + '"' + cfg(1) + xs + xsi + ' xsi:type="' + p + ':' + plain.type + '"', plain);
  const named = xdtoBody(h, value, p + ':', depth);
  return named && xdtoWrap(tag, ' xmlns="' + XML_ESC_ATTR(ns) + '" xmlns:' + p + '="' + XML_CORE + '"' + (named.of ? cfg(2) : '') + xs + xsi + ' xsi:type="' + p + ':' + named.type + '"', named.of ? { ...named, text: 'd' + depth + 'p2:' + named.text } : named);
}

// The value of the element at i: { value, end } or null.
function xdtoRead(h, nodes, i, wanted) {
  const n = nodes[i];
  if (!n || n.t !== 'start') return null;
  const bad = nodes.findIndex((x) => x.t === 'error');
  if (n.end === undefined) { if (bad >= 0) h.fail(nodes[bad].text, h.hostNode); return null; }
  const at = (ns, name) => { const a = n.attrs.find((x) => x.ns === ns && x.local === name); return a ? a.value : null; };
  const done = (value) => (value ? { value, end: n.end } : null);
  if (at(XML_XSI, 'nil') === 'true') return done(h.UNDEF);
  let type = wanted;
  const given = at(XML_XSI, 'type');
  if (given != null) { const [p, t] = given.includes(':') ? given.split(':') : ['', given]; type = (n.map.get(p) === XML_XS ? 'xs:' : n.map.get(p) === XML_CORE ? '' : n.map.get(p) === XML_CFG ? 'cfg:' : '?') + t; }
  else if (!type) type = n.ns === XML_XS ? 'xs:' + n.local : n.ns === XML_CORE ? n.local : n.ns === XML_CFG ? 'cfg:' + n.local : 'xs:string';
  const kids = [];
  let text = '';
  for (let j = i + 1; j < n.end; j++) { if (nodes[j].t === 'start') { kids.push(j); j = nodes[j].end; } else if (nodes[j].t === 'text' || nodes[j].t === 'entity') text += nodes[j].value; }
  const child = (j, name) => { for (let k = j + 1; k < nodes[j].end; k++) if (nodes[k].t === 'start') { if (nodes[k].local === name) return xdtoRead(h, nodes, k); k = nodes[k].end; } return null; };
  const typeOf = (j, t) => { const [p, name] = t.includes(':') ? t.split(':') : ['', t], ns = nodes[j].map.get(p); return ns === XML_XS ? Object.keys(XDTO_TYPES).filter((k) => XDTO_TYPES[k] === 'xs:' + name).map((k) => k[0].toUpperCase() + k.slice(1))[0] || null : ns === XML_CFG ? xdtoRefName(name) : null; };
  const textOf = (j) => { let t = ''; for (let k = j + 1; k < nodes[j].end; k++) if (nodes[k].t === 'text' || nodes[k].t === 'entity') t += nodes[k].value; return t; };
  const inside = (j) => { const out = []; for (let k = j + 1; k < nodes[j].end; k++) if (nodes[k].t === 'start') { out.push(k); k = nodes[k].end; } return out; };
  // ОписаниеТипов of the element j: its types and qualifiers.
  const described = (j) => {
    const types = [], q = {};
    for (const k of inside(j)) {
      if (nodes[k].local === 'Type') { const t = typeOf(k, textOf(k).trim()); if (!t) return null; types.push(t); continue; }
      const f = new Map(inside(k).map((x) => [nodes[x].local, textOf(x).trim()]));
      if (nodes[k].local === 'NumberQualifiers') q.num = { digits: Number(f.get('Digits') || 0), frac: Number(f.get('FractionDigits') || 0), nonNegative: f.get('AllowedSign') === 'Nonnegative' };
      else if (nodes[k].local === 'StringQualifiers') q.str = { length: Number(f.get('Length') || 0), fixed: f.get('AllowedLength') === 'Fixed' };
      else if (nodes[k].local === 'DateQualifiers') q.date = f.get('DateFractions') || 'DateTime';
      else return null;
    }
    return { k: 'typedesc', types, text: types.length ? types.join(', ') : 'Произвольный', ...(Object.keys(q).length ? { q } : {}) };
  };
  if (type === 'Type') { const t = typeOf(i, text.trim()); return t ? done({ k: 'type', name: t }) : null; }
  if (type === 'TypeDescription') return done(described(i));
  if (type === 'ValueTable') {
    const columns = [], rows = [];
    for (const j of kids) {
      const own = inside(j), one = (name) => own.find((x) => nodes[x].local === name);
      if (nodes[j].local === 'column') {
        const td = one('ValueType') === undefined ? null : described(one('ValueType'));
        if (one('Name') === undefined || !td) return null;
        columns.push({ name: textOf(one('Name')), td, title: one('Title') === undefined ? '' : textOf(one('Title')) });
      } else if (nodes[j].local === 'row') {
        const cells = own.map((x, c) => { const only = columns[c] && columns[c].td.types.length === 1 ? columns[c].td.types[0] : null; return xdtoRead(h, nodes, x, nodes[x].attrs.some((a) => a.ns === XML_XSI) || !only ? undefined : XDTO_TYPES[only.toLowerCase()] || 'cfg:' + xdtoRefType(only)); });
        if (cells.includes(null) || cells.length !== columns.length) return null;
        rows.push(cells.map((x) => x.value));
      } else return null;
    }
    const t = h.table(columns.map((c) => [c.name, c.title || c.name]), rows);
    if (t.columnTitles) for (const c of columns) if (!c.title) t.columnTitles.delete(c.name.toLowerCase());
    t.columnTypes = new Map(columns.filter((c) => c.td.types.length).map((c) => [c.name.toLowerCase(), c.td]));
    return done(t);
  }
  if (type === 'ValueListType') {
    const items = [];
    let td = null;
    for (const j of kids) {
      if (nodes[j].local === 'valueType') { td = described(j); if (!td) return null; continue; }
      if (nodes[j].local !== 'item') continue;
      const own = inside(j), one = (name) => own.find((x) => nodes[x].local === name), x = one('value') === undefined ? null : xdtoRead(h, nodes, one('value'));
      if (!x) return null;
      items.push([x.value, one('presentation') === undefined ? '' : textOf(one('presentation')), one('checkState') !== undefined && textOf(one('checkState')).trim() === '1']);
    }
    const list = h.valueList(items);
    if (td && td.types.length) list.valueType = td;
    return done(list);
  }
  const m = /^(Fixed)?(Array|Structure|Map)$/.exec(type);
  if (m) {
    const fixed = m[1] ? { fixed: true } : {};
    if (m[2] === 'Array') {
      const items = kids.map((j) => xdtoRead(h, nodes, j));
      return items.includes(null) ? null : done({ k: 'array', items: items.map((x) => x.value), conds: items.map(() => null), ...fixed });
    }
    const pairs = [];
    for (const j of kids) {
      const value = child(j, 'Value');
      const name = m[2] === 'Map' ? child(j, 'Key') : { value: h.str((nodes[j].attrs.find((a) => a.name === 'name') || {}).value || '') };
      if (!value || !name) return null;
      pairs.push([name.value, value.value]);
    }
    const s = h.structOf(pairs, m[2] === 'Map');
    if (s && m[1]) s.fixed = true;
    return done(s);
  }
  const t = text.trim();
  // A reference: by its identifier, of an enumeration by the name of the value.
  if (type.startsWith('cfg:')) {
    const name = xdtoRefName(type.slice(4)), at2 = name ? name.indexOf('Ссылка.') : -1;
    if (at2 < 0) return null;
    const owner = refSpelling(name.slice(0, at2) + '.' + name.slice(at2 + 7) + '.X').split('.').slice(0, 2).join('.');
    return done(name.startsWith('Перечисление') ? { k: 'mdenum', text: owner + '.' + (t || 'ПустаяСсылка') } : refById(h.mocks, owner, t));
  }
  switch (type) {
    case 'xs:string': return done(h.str(text));
    case 'xs:decimal': case 'xs:integer': case 'xs:int': case 'xs:long': case 'xs:double': case 'xs:float': return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t) ? done(numberIn(t)) : null;
    case 'xs:boolean': return /^(true|1)$/.test(t) ? done(h.bool(true)) : /^(false|0)$/.test(t) ? done(h.bool(false)) : null;
    case 'xs:dateTime': case 'xs:date': { const d = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d):(\d\d))?$/.exec(t); return d ? done({ k: 'date', v: d.slice(1, 7).map((x) => x || '00').join('') }) : null; }
    case 'xs:base64Binary': return done(h.fromBase64(t));
    case 'Null': return done({ k: 'null' });
    case 'UUID': return done(h.uuidOf(t));
    default: return null;
  }
}
// The element a reader stands at (the next one, when it stands before it): { nodes, pos }; null — none known.
export function xmlReaderAt(h, reader) {
  const st = reader && reader.k === 'rec' && reader.host === XML_READER ? xmlState(reader) : null;
  if (!st) return null;
  while (!st.nodes[st.pos] || st.nodes[st.pos].t !== 'start') { if (st.nodes[st.pos] && st.nodes[st.pos].t !== 'pi') return null; if (!xmlStep(h, reader, st)) return null; }
  return st.nodes[st.pos].end === undefined ? null : st;
}
// The reader goes past the element read; one not read leaves its place unknown.
export function xmlReaderPass(h, reader, st, read) {
  if (!read) { hSet(h, reader, 'pos', null); return; }
  st.pos = st.nodes[st.pos].end;
  xmlStep(h, reader, st);
}
export const XDTO_SERIALIZER = {
  method(h, rec, l, args) {
    if (l === 'записатьxml' || l === 'writexml') {
      const w = args[0];
      if (!w || w.k !== 'rec') return null;
      xmlWriteBlock(w, xdtoWrite(h, w, args[1] || h.UNDEF, args.slice(2)));
      return h.UNDEF;
    }
    if (l === 'прочитатьxml' || l === 'readxml') {
      const reader = args[0];
      const st = reader && reader.k === 'rec' && reader.host === XML_READER ? xmlState(reader) : null;
      if (!st) return null;
      while (!st.nodes[st.pos] || st.nodes[st.pos].t === 'pi') { const r = xmlStep(h, reader, st); if (!r) return null; }
      if (h.a.options.computing && !args[1]) { const made = dcsOfReader(h, reader, ''); if (made) return made; }
      if (h.a.options.computing && hOk(args[1]) && args[1].k === 'type' && /^(Схема|Настройки)КомпоновкиДанных$/i.test(args[1].name)) return dcsOfReader(h, reader, args[1].name);
      const type = hOk(args[1]) ? (args[1].k === 'type' ? XDTO_TYPES[String(args[1].name).toLowerCase()] : null) : undefined;
      const r = type === null || (hOk(args[1]) && !type) ? null : xdtoRead(h, st.nodes, st.pos, type);
      if (!r) { hSet(h, reader, 'pos', null); return null; }
      hSet(h, reader, 'pos', hNum(r.end));
      hSet(h, reader, 'attr', hNum(-1));
      st.pos = r.end;
      xmlStep(h, reader, st);
      return r.value;
    }
    return undefined;
  },
};
