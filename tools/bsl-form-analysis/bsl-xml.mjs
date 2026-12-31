// ЧтениеXML, ПостроительDOM with ДокументDOM, ЗаписьDOM, XPath of a document and
// СериализаторXDTO of plain values, as 1C 8.3.27 computes them (bsl-host.1c.json).
// The objects keep what changes in the journaled box of their record (bsl-host.mjs):
// a branch of an unknown condition puts it back.
import { hostRec, hostRaw, hRaw, hSet, hKnown, hStr, hNum, hOk } from './bsl-host.mjs';
import { xmlWriteBlock } from './bsl-objects.mjs';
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
      if (!an || from === j) return error(from, an ? 'attributes construct error' : 'error parsing attribute name');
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
    out.push({ t: 'start', name, prefix, local, ns: el.ns, attrs, map });
    if (s[j] === '/') {
      out.push({ t: 'end', name, prefix, local, ns: el.ns, map });
      out[el.at].end = out.length - 1;
      out[el.at].short = true;
      i = j + 2;
    } else { stack.push(el); lastOpen = i = j + 1; }
  }
}

// ---------- ЧтениеXML ----------
const XML_TYPES = { start: 'НачалоЭлемента', end: 'КонецЭлемента', text: 'Текст', pi: 'ИнструкцияОбработки', entity: 'СсылкаНаСущность', attr: 'Атрибут' };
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
const xmlFindAttr = (n, args) => {
  const attrs = n && n.t === 'start' ? n.attrs : [];
  const x = args[0];
  if (x && x.k === 'num') return attrs[Math.trunc(x.v)];
  if (hStr(x) == null) return null;
  const ns = hOk(args[1]) ? hStr(args[1]) : undefined;
  if (ns === null) return null;
  return attrs.find((a) => (ns === undefined ? a.name === x.v : a.local === x.v && a.ns === ns));
};
const XML_READER = {
  closed: true,
  method(h, rec, l, args) {
    if (l === 'установитьстроку' || l === 'setstring') { xmlReaderText(h, rec, hStr(args[0])); return h.UNDEF; }
    if (l === 'открытьфайл' || l === 'openfile') { xmlReaderText(h, rec, h.hostText(args[0], 'utf-8', 'xml')); return h.UNDEF; }
    if (l === 'открытьпоток' || l === 'openstream') { xmlReaderText(h, rec, h.hostStreamText(args[0], 'utf-8')); return h.UNDEF; }
    if (l === 'закрыть' || l === 'close') { hSet(h, rec, 'nodes', hostRaw([])); hSet(h, rec, 'pos', hNum(-1)); hSet(h, rec, 'attr', hNum(-1)); return h.UNDEF; }
    const st = xmlState(rec);
    if (!st) return null;
    const cur = st.nodes[st.pos];
    switch (l) {
      case 'прочитать': case 'read': { const r = xmlStep(h, rec, st); return r === null ? null : h.bool(r); }
      case 'прочитатьатрибут': case 'readattribute': {
        if (!cur || cur.t !== 'start' || st.attr + 1 >= cur.attrs.length) return h.bool(false);
        hSet(h, rec, 'attr', hNum(st.attr + 1));
        return h.bool(true);
      }
      // Reading an attribute by its name or number, or their count, returns the reader to the element.
      case 'количествоатрибутов': case 'attributecount':
        hSet(h, rec, 'attr', hNum(-1));
        return h.num(cur && cur.t === 'start' ? cur.attrs.length : 0);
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
      case 'имеетзначение': case 'hasvalue': return h.bool(!!n && (n.t === 'text' || n.t === 'pi'));
      case 'этоатрибутпоумолчанию': case 'isdefaultattribute': return h.UNDEF;
      case 'версияxml': case 'xmlversion': return h.str('1.0');
      case 'кодировкаxml': case 'xmlencoding': case 'кодировкаисточника': case 'inputencoding': return h.str('UTF-8');
      case 'базовыйuri': case 'baseuri': return h.str('');
      case 'автономный': case 'standalone': return h.bool(false);
      case 'язык': case 'lang': case 'параметры': case 'settings': return null;
      case 'контекстпространствимен': case 'namespacecontext': return hostRec(h, 'КонтекстПространствИменXML', { method: (h2, r, name, a) => (/^(найтиuriпространстваимен|lookupnamespaceuri)$/.test(name) ? XML_READER.method(h2, rec, name, a) : undefined) }, {});
      default: return undefined;
    }
  },
};

// ---------- ДокументDOM ----------
// A document is one record with the box of its nodes: «<id>.<field>» of a node is a slot
// (children, attrs, parent, value); what does not change (kind, name) is in the node itself.
const DOM_TYPES = { el: ['ЭлементDOM', 'Элемент'], text: ['ТекстDOM', 'Текст'], pi: ['ИнструкцияОбработкиDOM', 'ИнструкцияОбработки'], attr: ['АтрибутDOM', 'Атрибут'], doc: ['ДокументDOM', 'Документ'], comment: ['КомментарийDOM', 'Комментарий'], cdata: ['СекцияCDATADOM', 'СекцияCDATA'] };

function domDocument(h) {
  const rec = hostRec(h, 'ДокументDOM', DOM_NODE, {});
  rec.dom = { rec, recs: new Map(), next: 1 };
  rec.domNode = domNode(rec.dom, { kind: 'doc', name: '#document' });
  rec.dom.recs.set(rec.domNode.id, rec);
  rec.state.set(rec.domNode.id + '.children', hostRaw([]));
  return rec;
}
const domNode = (doc, node) => ({ prefix: '', local: node.name, ns: '', ...node, doc, id: doc.next++ });
const domGet = (n, field) => hRaw(n.doc.rec, n.id + '.' + field);
const domSet = (h, n, field, v) => hSet(h, n.doc.rec, n.id + '.' + field, v === null ? null : hostRaw(v));
function domRec(h, node) {
  if (!node) return h.UNDEF;
  let rec = node.doc.recs.get(node.id);
  if (!rec) {
    rec = hostRec(h, DOM_TYPES[node.kind][0], DOM_NODE, {});
    rec.domNode = node;
    node.doc.recs.set(node.id, rec);
  }
  return rec;
}
function domList(h, type, nodes, live) {
  const rec = hostRec(h, type, DOM_LIST, {});
  rec.domNodes = live || (() => nodes);
  return rec;
}

// The nodes under the reader's position to its end: false — not known.
function domBuild(h, doc, parent, nodes, from) {
  const stack = [{ node: parent, kids: [] }];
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
    if (x.t === 'text') { if (!x.blank) place(domNode(doc, { kind: 'text', name: '#text' }), x.value); continue; }
    if (x.t === 'entity') { place(domNode(doc, { kind: 'text', name: '#text' }), x.value); continue; }
    if (x.t === 'pi') { place(domNode(doc, { kind: 'pi', name: x.name }), x.value); continue; }
    if (x.t === 'end') { close(); if (stack.length === 1) { close(); return i; } continue; }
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
  while (stack.length) close();
  return nodes.length;
}

export const DOM_BUILDER = {
  method(h, rec, l, args) {
    if (l !== 'прочитать' && l !== 'read') return undefined;
    const reader = args[0];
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
function domText(n) {
  if (n.kind !== 'el' && n.kind !== 'doc') return domGet(n, 'value') ?? null;
  const kids = domGet(n, 'children');
  if (!kids) return null;
  let out = '';
  for (const c of kids) { if (c.kind === 'pi' || c.kind === 'comment') continue; const t = domText(c); if (t == null) return null; out += t; }
  return out;
}
function domAll(n, test, out = [], self = false) {
  if (self && test(n)) out.push(n);
  const kids = n.kind === 'el' || n.kind === 'doc' ? domGet(n, 'children') : [];
  if (!kids) throw new DomUnknown();
  for (const c of kids) domAll(c, test, out, true);
  return out;
}
class DomUnknown extends Error {}
const domTry = (f) => { try { return f(); } catch (e) { if (e instanceof DomUnknown) return null; throw e; } };

const DOM_NODE = {
  get(h, rec, l) {
    const n = rec.domNode;
    const kids = () => { const k = n.kind === 'el' || n.kind === 'doc' ? domGet(n, 'children') : []; if (!k) throw new DomUnknown(); return k; };
    const parent = () => { const p = n.kind === 'doc' ? null : hRaw(n.doc.rec, n.id + '.parent', true); if (p === undefined) throw new DomUnknown(); return p; };
    const beside = (d) => { const p = parent(); if (!p || n.kind === 'attr') return h.UNDEF; const k = domGet(p, 'children'); if (!k) throw new DomUnknown(); return domRec(h, k[k.indexOf(n) + d]); };
    const text = (v) => (v == null ? null : h.str(v));
    return domTry(() => {
      switch (l) {
        case 'имяузла': case 'nodename': return h.str(n.name);
        case 'типузла': case 'nodetype': return { k: 'enum', text: 'ТипУзлаDOM.' + DOM_TYPES[n.kind][1] };
        case 'локальноеимя': case 'localname': return h.str(n.local);
        case 'префикс': case 'prefix': return h.str(n.prefix);
        case 'uriпространстваимен': case 'namespaceuri': return h.str(n.ns);
        case 'значениеузла': case 'nodevalue': return n.kind === 'el' || n.kind === 'doc' ? h.UNDEF : n.kind === 'pi' ? h.str('') : text(domGet(n, 'value'));
        case 'текстовоесодержимое': case 'textcontent': return n.kind === 'doc' ? h.UNDEF : n.kind === 'pi' ? h.str('') : text(domText(n));
        case 'родительскийузел': case 'parentnode': return n.kind === 'attr' ? h.UNDEF : domRec(h, parent());
        case 'документвладелец': case 'ownerdocument': return n.kind === 'doc' ? h.UNDEF : n.doc.rec;
        case 'дочерниеузлы': case 'childnodes': return domList(h, 'СписокУзловDOM', null, () => domGet(n, 'children') || (n.kind === 'el' || n.kind === 'doc' ? null : []));
        case 'первыйдочерний': case 'firstchild': return domRec(h, kids()[0]);
        case 'последнийдочерний': case 'lastchild': return domRec(h, kids()[kids().length - 1]);
        case 'следующийсоседний': case 'nextsibling': return beside(1);
        case 'предыдущийсоседний': case 'previoussibling': return beside(-1);
        case 'элементдокумента': case 'documentelement': return n.kind === 'doc' ? domRec(h, kids().find((x) => x.kind === 'el')) : undefined;
        case 'имяэлемента': case 'tagname': return n.kind === 'el' ? h.str(n.name) : undefined;
        case 'атрибуты': case 'attributes': return n.kind === 'el' ? domList(h, 'КоллекцияАтрибутовDOM', null, () => domGet(n, 'attrs')) : h.UNDEF;
        case 'имя': case 'name': return n.kind === 'attr' ? h.str(n.name) : undefined;
        case 'значение': case 'value': return n.kind === 'attr' ? text(domGet(n, 'value')) : undefined;
        case 'элементвладелец': case 'ownerelement': return n.kind === 'attr' ? domRec(h, parent()) : undefined;
        case 'данные': case 'data': return n.kind === 'text' || n.kind === 'pi' || n.kind === 'comment' || n.kind === 'cdata' ? text(domGet(n, 'value')) : undefined;
        case 'цель': case 'target': return n.kind === 'pi' ? h.str(n.name) : undefined;
        default: return undefined;
      }
    });
  },
  // Unknown fields fail, as in 1C.
  closed: true,
  set(h, rec, l, value) {
    const n = rec.domNode;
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
      return attrs().find((a) => a.name === name && (!a.prefix || a.prefix === 'xmlns'));
    };
    const kids = () => { const k = domGet(n, 'children'); if (!k) throw new DomUnknown(); return k; };
    const insert = (child, before) => {
      if (!child || child.doc !== n.doc) return null;
      const old = hRaw(child.doc.rec, child.id + '.parent', true);
      if (old) domSet(h, old, 'children', (domGet(old, 'children') || []).filter((x) => x !== child));
      const list = kids().slice();
      list.splice(before ? list.indexOf(before) : list.length, 0, child);
      domSet(h, n, 'children', list);
      domSet(h, child, 'parent', n);
      return domRec(h, child);
    };
    return domTry(() => {
      switch (l) {
        case 'естьдочерниеузлы': case 'haschildnodes': return h.bool(kids().length > 0);
        case 'естьатрибуты': case 'hasattributes': return h.bool(attrs().length > 0);
        case 'получитьатрибут': case 'getattribute': { const a = find(); if (!a) return h.UNDEF; const v = domGet(a, 'value'); return v == null ? null : h.str(v); }
        case 'естьатрибут': case 'hasattribute': return h.bool(!!find());
        case 'получитьузелатрибута': case 'getattributenode': return domRec(h, find());
        case 'получитьэлементыпоимени': case 'getelementbytagname': case 'getelementsbytagname': {
          const two = hOk(args[1]);
          const ns = two ? s(0) : null, name = two ? s(1) : s(0);
          if (name == null || (two && ns == null)) return null;
          const list = domAll(n, (x) => x.kind === 'el' && (two ? (ns === '*' || x.ns === ns) && (name === '*' || x.local === name) : name === '*' || x.name === name || x.local === name));
          return domList(h, 'СписокУзловDOM', list);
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
          return domRec(h, domAdd(h, null, { kind: 'el', name, local: name.replace(/^.*:/, ''), prefix: name.includes(':') ? name.split(':')[0] : '', ns, doc: n.doc }));
        }
        case 'создатьтекстовыйузел': case 'createtextnode': return n.kind !== 'doc' ? undefined : s(0) == null ? null : domRec(h, domAdd(h, null, { kind: 'text', name: '#text', doc: n.doc }, s(0)));
        case 'создатькомментарий': case 'createcomment': return n.kind !== 'doc' ? undefined : s(0) == null ? null : domRec(h, domAdd(h, null, { kind: 'comment', name: '#comment', doc: n.doc }, s(0)));
        case 'вычислитьвыражениеxpath': case 'evaluatexpathexpression': {
          const at = given(1);
          if (s(0) == null || !at) return null;
          const resolve = args[2] && args[2].host === DOM_RESOLVER ? args[2].domMap : null;
          const r = xpathRun(s(0), at, resolve);
          if (r === null) return null;
          const rec2 = hostRec(h, 'РезультатXPath', XPATH_RESULT, { pos: hNum(0) });
          rec2.xpath = r;
          return rec2;
        }
        default: return undefined;
      }
    });
  },
};
// A node made by the code: its slots are written as born ones.
function domAdd(h, parent, node, value) {
  const doc = parent ? parent.doc : node.doc;
  const n = domNode(doc, node);
  domSet(h, n, 'parent', parent || false);
  if (value !== undefined) domSet(h, n, 'value', value);
  if (n.kind === 'el') { domSet(h, n, 'children', []); domSet(h, n, 'attrs', []); }
  return n;
}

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
    return undefined;
  },
};
export const DOM_RESOLVER = {};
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

// ---------- XPath: location paths with predicates, count() and string() of them ----------
const XPATH_RESULT = {
  method(h, rec, l) {
    if (l !== 'получитьследующий' && l !== 'iteratenext') return undefined;
    const pos = hKnown(rec, 'pos');
    if (pos === undefined) return null;
    if (!Array.isArray(rec.xpath)) return h.UNDEF;
    hSet(h, rec, 'pos', hNum(pos + 1));
    return domRec(h, rec.xpath[pos]);
  },
  get(h, rec, l) {
    const v = rec.xpath;
    if (l === 'типрезультата' || l === 'resulttype') return { k: 'enum', text: 'ТипРезультатаDOMXPath.' + (Array.isArray(v) ? 'НеупорядоченныйИтераторУзлов' : typeof v === 'number' ? 'Число' : 'Строка') };
    if (l === 'числовоезначение' || l === 'numbervalue') return typeof v === 'number' ? h.num(v) : null;
    if (l === 'строковоезначение' || l === 'stringvalue') return typeof v === 'string' ? h.str(v) : null;
    return undefined;
  },
};
// A list of nodes, a number, a string; null — an expression not followed.
function xpathRun(expr, at, resolve) {
  const fn = /^\s*(count|string)\s*\(([\s\S]*)\)\s*$/.exec(expr);
  if (fn) {
    const inner = xpathRun(fn[2], at, resolve);
    if (!Array.isArray(inner)) return null;
    if (fn[1] === 'count') return inner.length;
    return inner.length ? domText(inner[0]) : '';
  }
  // Split outside brackets and quotes.
  const split = (s, sep) => {
    const out = [''];
    let depth = 0, q = '';
    for (const c of s) {
      if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c;
      else if ('[('.includes(c)) depth++; else if ('])'.includes(c)) depth--;
      if (c === sep && !depth && !q) out.push(''); else out[out.length - 1] += c;
    }
    return out;
  };
  const alts = split(expr, '|');
  if (alts.length > 1) {
    const lists = alts.map((a) => xpathRun(a, at, resolve));
    return lists.every(Array.isArray) ? xpathOrder([...new Set(lists.flat())], at) : null;
  }
  const parts = split(expr.trim(), '/');
  let cur = [at];
  if (expr.trim().startsWith('/')) { cur = [at.doc.rec.domNode]; parts.shift(); if (parts.length === 1 && !parts[0]) return cur; }
  // From the document a relative path goes from its element (checked in 1C).
  else if (at.kind === 'doc') cur = (domGet(at, 'children') || []).filter((x) => x.kind === 'el');
  let deep = false;
  for (const raw of parts) {
    const step = raw.trim();
    if (!step) { deep = true; continue; }
    const m = /^(@|attribute::|child::|parent::|self::|descendant::|descendant-or-self::)?((?:[\p{L}_][\p{L}\d_.\-]*:)?(?:[\p{L}_][\p{L}\d_.\-]*|\*)(?:\(\))?|\.\.?)((?:\[[\s\S]*\])?)$/u.exec(step);
    if (!m) return null;
    const axis = m[1] === '@' ? 'attribute' : m[1] ? m[1].slice(0, -2) : m[2] === '.' ? 'self' : m[2] === '..' ? 'parent' : 'child';
    let test;
    if (m[2] === '.' || m[2] === '..' || m[2] === 'node()') test = () => true;
    else if (m[2] === 'text()') test = (n) => n.kind === 'text' || n.kind === 'cdata';
    else if (m[2] === 'comment()') test = (n) => n.kind === 'comment';
    else if (m[2].endsWith(')')) return null;
    else {
      const [p, name] = m[2].includes(':') ? m[2].split(':') : ['', m[2]];
      if (p && !(resolve && resolve.has(p))) return null;
      const ns = p ? resolve.get(p) : '';
      test = (n) => (n.kind === 'el' || n.kind === 'attr') && n.ns !== XML_NS && (name === '*' ? !p || n.ns === ns : n.local === name && n.ns === ns);
    }
    const kidsOf = (n) => (n.kind === 'el' || n.kind === 'doc' ? domGet(n, 'children') : []);
    const from = deep ? xpathOrder([...new Set(cur.flatMap((n) => domAll(n, () => true, [], true)))], at) : cur;
    deep = false;
    const predicates = [];
    let rest = m[3];
    while (rest) { let depth = 0, i = 0, q = ''; for (; i < rest.length; i++) { const c = rest[i]; if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '[') depth++; else if (c === ']' && --depth === 0) break; } predicates.push(rest.slice(1, i)); rest = rest.slice(i + 1).trim(); }
    const next = [];
    for (const n of from) {
      let list = axis === 'self' ? [n] : axis === 'parent' ? [hRaw(n.doc.rec, n.id + '.parent', true)].filter(Boolean) : axis === 'attribute' ? (n.kind === 'el' ? domGet(n, 'attrs') : []) : axis === 'child' ? kidsOf(n) : domAll(n, () => true, [], axis === 'descendant-or-self');
      if (!list) return null;
      list = list.filter(test);
      for (const p of predicates) {
        const kept = [];
        for (let i = 0; i < list.length; i++) { const t = xpathTest(p, list[i], i + 1, list.length, resolve); if (t === null) return null; if (t) kept.push(list[i]); }
        list = kept;
      }
      next.push(...list);
    }
    cur = [...new Set(next)];
  }
  return cur;
}
function xpathOrder(nodes, at) {
  const order = new Map();
  const visit = (n) => { order.set(n, order.size); for (const a of (n.kind === 'el' && domGet(n, 'attrs')) || []) order.set(a, order.size); for (const c of ((n.kind === 'el' || n.kind === 'doc') && domGet(n, 'children')) || []) visit(c); };
  visit(at.doc.rec.domNode);
  return nodes.sort((a, b) => order.get(a) - order.get(b));
}
function xpathTest(p, n, pos, size, resolve) {
  p = p.trim();
  const and = p.split(/\s+and\s+/);
  if (and.length > 1) { const all = and.map((x) => xpathTest(x, n, pos, size, resolve)); return all.includes(null) ? null : all.every(Boolean); }
  const or = p.split(/\s+or\s+/);
  if (or.length > 1) { const all = or.map((x) => xpathTest(x, n, pos, size, resolve)); return all.includes(null) ? null : all.some(Boolean); }
  if (/^\d+$/.test(p)) return pos === Number(p);
  if (p === 'last()') return pos === size;
  const val = (x) => {
    x = x.trim();
    const q = /^(["'])([\s\S]*)\1$/.exec(x);
    if (q) return [q[2]];
    if (/^-?\d+(\.\d+)?$/.test(x)) return [Number(x)];
    if (x === 'position()') return [pos];
    if (x === 'last()') return [size];
    const list = xpathRun(x, n, resolve);
    return Array.isArray(list) ? list.map(domText) : typeof list === 'number' ? [list] : null;
  };
  const has = /^(contains|starts-with)\s*\(([\s\S]*),([\s\S]*)\)$/.exec(p);
  if (has) { const a = val(has[2]), b = val(has[3]); if (!a || !b) return null; const x = String(a[0] ?? ''), y = String(b[0] ?? ''); return has[1] === 'contains' ? x.includes(y) : x.startsWith(y); }
  const not = /^not\s*\(([\s\S]*)\)$/.exec(p);
  if (not) { const t = xpathTest(not[1], n, pos, size, resolve); return t === null ? null : !t; }
  const cmp = /^([\s\S]+?)(!=|<=|>=|=|<|>)([\s\S]+)$/.exec(p);
  if (cmp) {
    const a = val(cmp[1]), b = val(cmp[3]);
    if (!a || !b) return null;
    const op = cmp[2];
    return a.some((x) => b.some((y) => {
      if (op !== '=' && op !== '!=') { x = Number(x); y = Number(y); return op === '<' ? x < y : op === '>' ? x > y : op === '<=' ? x <= y : x >= y; }
      const same = typeof x === 'number' || typeof y === 'number' ? Number(x) === Number(y) : x === y;
      return op === '=' ? same : !same;
    }));
  }
  const v = val(p);
  return v ? v.length > 0 : null;
}

// ---------- ЗаписьDOM ----------
export const XML_ESC = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const XML_ESC_ATTR = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
// The lines of an element; null — a content not followed (text beside elements).
function domLines(n, indent, extra = '') {
  const attrs = domGet(n, 'attrs'), kids = domGet(n, 'children');
  if (!attrs || !kids) return null;
  let open = '<' + n.name + extra;
  for (const a of attrs) { const v = domGet(a, 'value'); if (v == null || /[\t\r\n>]/.test(v)) return null; open += ' ' + a.name + '="' + XML_ESC_ATTR(v) + '"'; }
  if (!kids.length) return [open + '/>'];
  if (kids.every((c) => c.kind === 'text')) { const t = domText(n); return t == null ? null : [open + '>' + XML_ESC(t) + '</' + n.name + '>']; }
  if (kids.some((c) => c.kind === 'text' || c.kind === 'cdata')) return null;
  const out = [open + '>'];
  for (const c of kids) {
    const inner = c.kind === 'el' ? domLines(c, indent) : c.kind === 'comment' ? ['<!--' + domGet(c, 'value') + '-->'] : ['<?' + c.name + ' ' + domGet(c, 'value') + '?>'];
    if (!inner) return null;
    out.push(...inner.map((x) => indent + x));
  }
  out.push('</' + n.name + '>');
  return out;
}
export const DOM_WRITER = {
  method(h, rec, l, args) {
    if (l !== 'записать' && l !== 'write') return undefined;
    const [d, w] = args;
    if (!d || d.host !== DOM_NODE || !w || w.k !== 'rec') return null;
    const n = d.domNode;
    if (n.kind !== 'doc' && n.kind !== 'el') return null;
    let lines = [];
    if (n.kind === 'doc') {
      lines.push('<?xml version="1.0"' + (w.xmlEncoding ? ' encoding="' + w.xmlEncoding + '"' : '') + '?>');
      for (const c of domGet(n, 'children') || []) { const x = c.kind === 'el' ? domLines(c, w.xmlIndent || '\t') : null; if (!x) { lines = null; break; } lines.push(...x); }
    } else {
      // A part of a document declares the prefix it takes from around.
      const own = (domGet(n, 'attrs') || []).some((a) => a.name === (n.prefix ? 'xmlns:' + n.prefix : 'xmlns'));
      lines = domLines(n, w.xmlIndent || '\t', n.ns && !own ? ' xmlns' + (n.prefix ? ':' + n.prefix : '') + '="' + XML_ESC_ATTR(n.ns) + '"' : '');
    }
    xmlWriteBlock(w, lines);
    return h.UNDEF;
  },
};
export const newDomDocument = domDocument;

// ---------- СериализаторXDTO of plain values ----------
const xdtoDate = (d) => d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) + 'T' + d.slice(8, 10) + ':' + d.slice(10, 12) + ':' + d.slice(12, 14);
const XDTO_TYPES = { 'строка': 'xs:string', 'число': 'xs:decimal', 'булево': 'xs:boolean', 'дата': 'xs:dateTime' };
// { type, text } of a value with a text, { type, lines } of a collection; null — not written here.
function xdtoBody(h, value, pre) {
  const v = h.force(value);
  switch (v.k) {
    case 'str': return { type: 'xs:string', text: XML_ESC(v.v) };
    case 'num': return { type: 'xs:decimal', text: h.numText(v) };
    case 'bool': return { type: 'xs:boolean', text: v.v ? 'true' : 'false' };
    case 'date': return { type: 'xs:dateTime', text: xdtoDate(v.v) };
    case 'null': return { type: 'Null', text: '' };
    case 'undef': return v.empty || v.mock ? null : { nil: true };
    case 'type': { const t = XDTO_TYPES[String(v.name).toLowerCase()]; return t ? { type: 'Type', text: t } : null; }
    case 'rec':
      if (v.uuid) return { type: 'UUID', text: v.uuid };
      if (v.bytes && !v.buffer) return { type: 'xs:base64Binary', text: h.base64(v.bytes) };
      return null;
    case 'array': {
      if (v.openList || v.conds.some(Boolean)) return null;
      if (v.valueTable) return pre ? null : xdtoTable(h, v);
      if (v.valueList) return pre ? null : xdtoList(h, v);
      if (v.tabular || v.treeRows) return null;
      const lines = [];
      for (const x of v.items) { const e = xdtoElement(h, x, pre + 'Value', pre); if (!e) return null; lines.push(...e); }
      return { type: v.fixed ? 'FixedArray' : 'Array', lines };
    }
    case 'struct': {
      if (v.open || v.columns || v.dcsType || v.ofData) return null;
      const lines = [];
      for (const f of v.map.values()) {
        const value2 = xdtoElement(h, f.value, pre + 'Value', pre);
        if (!value2) return null;
        if (v.isMap) {
          const key = xdtoElement(h, f.key || h.str(f.name), pre + 'Key', pre);
          if (!key) return null;
          lines.push('<' + pre + 'pair>', ...[...key, ...value2].map((x) => '\t' + x), '</' + pre + 'pair>');
        } else lines.push('<' + pre + 'Property name="' + XML_ESC_ATTR(f.name) + '">', ...value2.map((x) => '\t' + x), '</' + pre + 'Property>');
      }
      return { type: (v.fixed ? 'Fixed' : '') + (v.isMap ? 'Map' : 'Structure'), lines };
    }
    default: return null;
  }
}
// A value table with columns without a type and a title, a value list without marks.
function xdtoTable(h, t) {
  const keys = [...t.columns.keys()];
  if (keys.includes('*') || (t.columnTypes && t.columnTypes.size) || (t.columnTitles && t.columnTitles.size)) return null;
  const lines = keys.flatMap((c) => ['<column>', '\t<Name xsi:type="xs:string">' + ((t.columnNames && t.columnNames.get(c)) || c) + '</Name>', '\t<ValueType/>', '</column>']);
  for (const row of t.items) {
    const cells = keys.map((c) => xdtoElement(h, row.map.get(c) ? row.map.get(c).value : h.UNDEF, 'Value', ''));
    if (cells.includes(null)) return null;
    lines.push('<row>', ...cells.flat().map((x) => '\t' + x), '</row>');
  }
  return { type: 'ValueTable', lines };
}
function xdtoList(h, v) {
  const lines = ['<valueType/>', '<lastId xsi:type="xs:decimal">' + (v.items.length - 1) + '</lastId>'];
  for (const [i, x] of v.items.entries()) {
    const f = (k) => (x.map.get(k) ? h.force(x.map.get(k).value) : h.UNDEF);
    const value = xdtoElement(h, f('значение'), 'value', ''), text = f('представление'), mark = f('пометка');
    if (!value || text.k !== 'str' || (mark.k !== 'undef' && !(mark.k === 'bool' && !mark.v))) return null;
    lines.push('<item>', ...value.map((y) => '\t' + y), ...(text.v ? ['\t<presentation>' + XML_ESC(text.v) + '</presentation>'] : []), '\t<id xsi:type="xs:decimal">' + i + '</id>', '</item>');
  }
  return v.items.length ? { type: 'ValueListType', lines } : null;
}
function xdtoElement(h, value, tag, pre) {
  const b = xdtoBody(h, value, pre);
  if (!b) return null;
  if (b.nil) return ['<' + tag + ' xsi:nil="true"/>'];
  return xdtoWrap(tag, ' xsi:type="' + (b.type.startsWith('xs:') ? '' : pre) + b.type + '"', b);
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
  const names = rest.filter((x) => !isType(x));
  if (names.some((x) => x.k !== 'str') || names.length > 2) return null;
  const xs = ' xmlns:xs="' + XML_XS + '"', xsi = ' xmlns:xsi="' + XML_XSI + '"';
  const plain = xdtoBody(h, value, '');
  if (!plain) return null;
  if (!names.length) {
    if (plain.nil) return ['<Undefined xmlns=""' + xs + xsi + ' xsi:nil="true"/>'];
    const isXs = plain.type.startsWith('xs:');
    const tag = plain.type.replace(/^xs:/, '');
    return xdtoWrap(tag, ' xmlns="' + (isXs ? XML_XS : XML_CORE) + '"' + (isXs ? '' : xs) + xsi + (explicit ? ' xsi:type="' + tag + '"' : ''), plain);
  }
  const tag = names[0].v, ns = names[1] ? names[1].v : '';
  if (plain.nil) return ['<' + tag + ' xmlns="' + XML_ESC_ATTR(ns) + '"' + xs + xsi + ' xsi:nil="true"/>'];
  if (plain.type.startsWith('xs:')) return xdtoWrap(tag, ' xmlns="' + XML_ESC_ATTR(ns) + '"' + xs + xsi + (explicit ? ' xsi:type="' + plain.type + '"' : ''), plain);
  if (!explicit) return null;
  const named = xdtoBody(h, value, 'd1p1:');
  return named && xdtoWrap(tag, ' xmlns="' + XML_ESC_ATTR(ns) + '" xmlns:d1p1="' + XML_CORE + '"' + xs + xsi + ' xsi:type="d1p1:' + named.type + '"', named);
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
  if (given != null) { const [p, t] = given.includes(':') ? given.split(':') : ['', given]; type = (n.map.get(p) === XML_XS ? 'xs:' : n.map.get(p) === XML_CORE ? '' : '?') + t; }
  else if (!type) type = n.ns === XML_XS ? 'xs:' + n.local : n.ns === XML_CORE ? n.local : 'xs:string';
  const kids = [];
  let text = '';
  for (let j = i + 1; j < n.end; j++) { if (nodes[j].t === 'start') { kids.push(j); j = nodes[j].end; } else if (nodes[j].t === 'text' || nodes[j].t === 'entity') text += nodes[j].value; }
  const child = (j, name) => { for (let k = j + 1; k < nodes[j].end; k++) if (nodes[k].t === 'start') { if (nodes[k].local === name) return xdtoRead(h, nodes, k); k = nodes[k].end; } return null; };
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
  switch (type) {
    case 'xs:string': return done(h.str(text));
    case 'xs:decimal': case 'xs:integer': case 'xs:int': case 'xs:long': case 'xs:double': case 'xs:float': return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t) ? done(h.num(Number(t))) : null;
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
