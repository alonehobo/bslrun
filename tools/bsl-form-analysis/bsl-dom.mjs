// What stands beside ДокументDOM: XPath, ОбходДереваDOM, ИтераторУзловDOM, ФильтрУзловDOM, ЧтениеУзловDOM, ЗаписьУзловDOM,
// ДокументHTML with ЧтениеHTML and ЗаписьHTML, ПреобразованиеXSL and ПреобразованиеККаноническомуXML, as 1C 8.5.4 does them (bsl-dom.1c.json).
import { hostRec, hostRaw, hRaw, hSet, hKnown, hStr, hNum, hOk } from './bsl-host.mjs';
import { DOM_EXTRA, DOM_NODE, DOM_RESOLVER, XML_READER, DomUnknown, domTry, domGet, domSet, domAdd, domRec, domList, domText, domAll, newDomDocument, xmlNodes, xmlReaderAt, xmlReader, xmlReaderPass } from './bsl-xml.mjs';
import { xpathParse, xpathTools, XPathError, XPathUnknown } from './bsl-xpath.mjs';
import { xmlOpen, xmlWriteBlock, xmlWriting } from './bsl-markup.mjs';
import { htmlParse, htmlClass, htmlMember, htmlWrite } from './bsl-html.mjs';
import { xslTreeOf, xslCompile, xslRun, xslWrite, xslCanonical, XslError, XslUnknown } from './bsl-xslt.mjs';

const ND_XMLNS = 'http://www.w3.org/2000/xmlns/';
const ndBad = (h, n) => h.fail(`Несоответствие типов (параметр номер '${n}')`, h.hostNode);
const ndOf = (x) => (x && x.k === 'rec' && x.host === DOM_NODE ? x.domNode : null);
const ndSure = (v) => { if (v === null || v === undefined) throw new DomUnknown(); return v; };
const ndKids = (n) => (n.kind === 'el' || n.kind === 'doc' || n.kind === 'frag' ? ndSure(domGet(n, 'children')) : []);
const ndAttrs = (n) => (n.kind === 'el' ? ndSure(domGet(n, 'attrs')) : []);
const ndUp = (n) => (n.kind === 'doc' ? null : ndSure(hRaw(n.doc.rec, n.id + '.parent')) || null);
const ndValue = (n) => ndSure(domGet(n, 'value'));
const ND_TREE = { kids: ndKids, attrs: ndAttrs, parent: ndUp, value: ndValue };
const ndEnum = (text) => ({ k: 'enum', text });
const ndChoice = (x) => (x && x.k === 'enum' ? x.text.replace(/^.*\./, '').toLowerCase() : '');

// ---------- XPath ----------
const ND_WRONG = 'Результат выражения XPath не может быть преобразован к указанному типу';
const ND_RESULTS = { 'число': 'Число', number: 'Число', 'строка': 'Строка', string: 'Строка', 'булево': 'Булево', boolean: 'Булево', 'неупорядоченныйитераторузлов': 'НеупорядоченныйИтераторУзлов', unorderednodeiterator: 'НеупорядоченныйИтераторУзлов', 'упорядоченныйитераторузлов': 'УпорядоченныйИтераторУзлов', orderednodeiterator: 'УпорядоченныйИтераторУзлов',
  'неупорядоченныйснимокузлов': 'НеупорядоченныйСнимокУзлов', unorderednodesnapshot: 'НеупорядоченныйСнимокУзлов', 'упорядоченныйснимокузлов': 'УпорядоченныйСнимокУзлов', orderednodesnapshot: 'УпорядоченныйСнимокУзлов', 'любойнеупорядоченныйузел': 'ЛюбойНеупорядоченныйУзел', anyunorderednode: 'ЛюбойНеупорядоченныйУзел', 'первыйупорядоченныйузел': 'ПервыйУпорядоченныйУзел', firstorderednode: 'ПервыйУпорядоченныйУзел' };
const ND_RESULT = {
  closed: true,
  method(h, rec, l, args) {
    const v = rec.xpath;
    if (l === 'получитьследующий' || l === 'iteratenext') {
      const pos = hKnown(rec, 'pos');
      if (pos === undefined) return null;
      if (!Array.isArray(v)) return h.UNDEF;
      hSet(h, rec, 'pos', hNum(pos + 1));
      return domRec(h, v[pos]);
    }
    if (l === 'элементснимка' || l === 'snapshotitem') return Array.isArray(v) && args[0] && args[0].k === 'num' ? domRec(h, v[args[0].v]) : null;
    return undefined;
  },
  get(h, rec, l) {
    const v = rec.xpath, wrong = () => h.fail(ND_WRONG, h.hostNode);
    switch (l) {
      case 'типрезультата': case 'resulttype': return ndEnum('ТипРезультатаDOMXPath.' + rec.kind);
      case 'числовоезначение': case 'numbervalue': return typeof v !== 'number' ? wrong() : Number.isFinite(v) ? h.num(Number(v.toPrecision(15))) : null;
      case 'строковоезначение': case 'stringvalue': return typeof v === 'string' ? h.str(v) : wrong();
      case 'булевозначение': case 'booleanvalue': return typeof v === 'boolean' ? h.bool(v) : wrong();
      case 'размерснимка': case 'snapshotlength': return Array.isArray(v) && rec.kind !== 'НеупорядоченныйСнимокУзлов' ? h.num(v.length) : null;
      case 'одиночныйузелзначение': case 'singlenodevalue': return Array.isArray(v) ? domRec(h, v[0]) : null;
      case 'неверноесостояниеитератора': case 'invaliditeratorstate': return null;
      default: return undefined;
    }
  },
};
function ndXPath(h, text, at, resolver, wanted) {
  if (text == null || !at) return null;
  const map = resolver && resolver.host === DOM_RESOLVER ? resolver.domMap : null;
  const tools = xpathTools(ND_TREE);
  // A relative path of a document goes from its element.
  const node = at.kind === 'doc' ? ndKids(at).find((n) => n.kind === 'el') || at : at;
  let v;
  try {
    v = tools.value(xpathParse(text), { node, pos: 0, size: 0, space: (p) => (p === 'xml' ? 'http://www.w3.org/XML/1998/namespace' : map ? map.get(p) : undefined), byId: (id) => domAll(at.doc.rec.domNode, (x) => x.kind === 'el' && ndAttrs(x).some((a) => domGet(a, 'id') && ndValue(a) === id)) });
  } catch (e) {
    if (e instanceof XPathUnknown) return null;
    if (e instanceof XPathError) h.fail('Ошибка в выражении XPath\n' + e.message, h.hostNode);
    throw e;
  }
  const kind = ND_RESULTS[ndChoice(wanted)];
  // The asked kind is not a conversion: another one leaves the empty value, of nodes only whether there are any.
  const some = Array.isArray(v) && v.length > 0;
  if (kind === 'Число') v = typeof v === 'number' ? v : some ? 1 : 0; else if (kind === 'Строка') v = typeof v === 'string' ? v : some && !/^(el|doc|frag)$/.test(v[0].kind) ? ndValue(v[0]) : ''; else if (kind === 'Булево') v = typeof v === 'boolean' ? v : some; else if (kind && !Array.isArray(v)) v = [];
  const rec = hostRec(h, 'РезультатXPath', ND_RESULT, { pos: hNum(0) });
  rec.xpath = v;
  rec.kind = kind || (Array.isArray(v) ? 'НеупорядоченныйИтераторУзлов' : typeof v === 'number' ? 'Число' : typeof v === 'string' ? 'Строка' : 'Булево');
  return rec;
}
const ND_EXPRESSION = { method: (h, rec, l, args) => (l === 'вычислить' || l === 'evaluate' ? domTry(() => ndXPath(h, rec.text, ndOf(args[0]), rec.resolver, args[1])) : undefined) };

// ---------- ФильтрУзловDOM, ОбходДереваDOM, ИтераторУзловDOM ----------
const ND_SHOWS = [['Все', 'All', ''], ['Элемент', 'Element', 'el'], ['Атрибут', 'Attribute', 'attr'], ['Текст', 'Text', 'text'], ['СекцииCDATA', 'CDATASection', 'cdata'], ['СсылкуНаСущность', 'EntityReference', 'ent'], ['Сущность', 'Entity', 'entity'], ['ИнструкциюОбработки', 'ProcessingInstruction', 'pi'],
  ['Комментарий', 'Comment', 'comment'], ['Документ', 'Document', 'doc'], ['ОпределениеТипаДокумента', 'DocumentType', 'dtd'], ['ФрагментДокумента', 'DocumentFragment', 'frag'], ['Нотацию', 'Notation', 'notation']];
const ND_SHOW = new Map(ND_SHOWS.flatMap(([ru, en, kind]) => [['отображать' + ru.toLowerCase(), kind], ['show' + en.toLowerCase(), kind]]));
const ND_FILTER = {
  closed: true,
  get(h, rec, l) { const kind = ND_SHOW.get(l); return kind === undefined ? undefined : h.bool(rec.shows === null || (!!kind && rec.shows.has(kind))); },
  set(h, rec, l, value, name) { if (ND_SHOW.has(l)) h.fail('Поле объекта недоступно для записи (' + name + ')', h.hostNode); return false; },
};
export function newDomFilter(h, args) {
  const rec = hostRec(h, 'ФильтрУзловDOM', ND_FILTER, {});
  rec.shows = args.length ? new Set() : null;
  for (let i = 0; i < args.length; i++) {
    if (!hOk(args[i])) continue;
    const kind = args[i].k === 'enum' && /^(ПараметрыОтбораУзловDOM|DOMNodeFilterParameters)\./i.test(args[i].text) ? ND_SHOW.get(ndChoice(args[i])) : undefined;
    if (kind === undefined) { if (args[i].k === 'unknown') return null; ndBad(h, i + 1); }
    if (!kind) rec.shows = null; else if (rec.shows) rec.shows.add(kind);
  }
  return rec;
}
const ndWalkGet = (h, rec, l) => {
  if (l === 'корень' || l === 'root') return domRec(h, rec.root);
  if (l === 'фильтр' || l === 'filter') return (rec.filter ||= newDomFilter(h, []));
  return l === 'раскрыватьссылкинасущности' || l === 'expandentityreferences' ? h.bool(true) : undefined;
};
const ND_WALKER = {
  closed: true,
  get(h, rec, l) { if (l !== 'текущийузел' && l !== 'currentnode') return ndWalkGet(h, rec, l); const n = hRaw(rec, 'at'); return n ? domRec(h, n) : null; },
  set(h, rec, l, value) { if (l !== 'текущийузел' && l !== 'currentnode') return false; const n = ndOf(value); hSet(h, rec, 'at', n ? hostRaw(n) : null); return true; },
  method(h, rec, l) {
    const move = { 'первыйдочерний': 'first', firstchild: 'first', 'последнийдочерний': 'last', lastchild: 'last', 'следующийсоседний': 'after', nextsibling: 'after', 'предыдущийсоседний': 'before', previoussibling: 'before', 'родительскийузел': 'up', parentnode: 'up', 'следующийузел': 'next', nextnode: 'next', 'предыдущийузел': 'prev', previousnode: 'prev' }[l];
    if (!move) return undefined;
    return domTry(() => {
      const at = ndSure(hRaw(rec, 'at')), shown = (n) => ndShown(rec, n);
      // The nodes shown right under a node: what is hidden gives its place to its own.
      const under = (n) => ndKids(n).flatMap((c) => (shown(c) ? [c] : under(c)));
      const up = (n) => { if (n === rec.root) return null; let p = ndUp(n); while (p && p !== rec.root && !shown(p)) p = ndUp(p); return p; };
      const all = () => { const out = []; const go = (n) => { if (n === rec.root || shown(n)) out.push(n); ndKids(n).forEach(go); }; go(rec.root); return out; };
      let to = null;
      if (move === 'first') to = under(at)[0];
      else if (move === 'last') to = under(at).pop();
      else if (move === 'up') { const p = up(at); to = p && (p !== rec.root || shown(p)) ? p : null; } else if (move === 'after' || move === 'before') { const p = up(at), list = p ? under(p) : []; to = list[list.indexOf(at) + (move === 'after' ? 1 : -1)]; } else {
        const list = all(), i = list.indexOf(at);
        if (i < 0) return null;
        to = list[i + (move === 'next' ? 1 : -1)];
        if (to === rec.root && !shown(to)) to = null;
      }
      if (!to) return h.UNDEF;
      hSet(h, rec, 'at', hostRaw(to));
      return domRec(h, to);
    });
  },
};
const ndShown = (rec, n) => !rec.filter || rec.filter.shows === null || rec.filter.shows.has(n.kind);
const ND_ITERATOR = {
  closed: true,
  get: ndWalkGet,
  method(h, rec, l) {
    if (l === 'отсоединить' || l === 'detach') { hSet(h, rec, 'at', hostRaw({ off: true })); return h.UNDEF; }
    const next = l === 'следующийузел' || l === 'nextnode';
    if (!next && l !== 'предыдущийузел' && l !== 'previousnode') return undefined;
    return domTry(() => {
      const st = ndSure(hRaw(rec, 'at'));
      if (st.off) return h.UNDEF;
      const list = [];
      const go = (n) => { list.push(n); ndKids(n).forEach(go); };
      go(rec.root);
      // The node it stood at may be taken out of the tree: the nearest one before it that is left.
      let i = -1;
      if (st.list) { let k = st.list.indexOf(st.node); while (k >= 0 && !list.includes(st.list[k])) k--; i = k < 0 ? -1 : list.indexOf(st.list[k]); if (k >= 0 && st.list[k] !== st.node) st.before = false; }
      let to = next ? i + (st.before ? 0 : 1) : i - (st.before || !st.list ? 1 : 0);
      while (to >= 0 && to < list.length && !ndShown(rec, list[to])) to += next ? 1 : -1;
      if (to < 0 || to >= list.length) return h.UNDEF;
      hSet(h, rec, 'at', hostRaw({ node: list[to], before: !next, list }));
      return domRec(h, list[to]);
    });
  },
};
// (Документ, Корень, Фильтр) of Новый; СоздатьОбходДерева(Корень) of a document.
export function newDomWalk(h, args, walker) {
  if (!args.length || args.length > 3) return null;
  const doc = ndOf(args[0]), root = args.length === 1 ? doc : ndOf(args[1]), filter = hOk(args[2]) ? args[2] : null;
  if (!doc || doc.kind !== 'doc') ndBad(h, 1);
  if (!root) ndBad(h, 2);
  if (filter && filter.host !== ND_FILTER) ndBad(h, 3);
  return ndWalk(h, root, filter, walker);
}
function ndWalk(h, root, filter, walker) {
  const rec = hostRec(h, walker ? 'ОбходДереваDOM' : 'ИтераторУзловDOM', walker ? ND_WALKER : ND_ITERATOR, { at: hostRaw(walker ? root : {}) });
  rec.root = root;
  rec.filter = filter;
  return rec;
}

// ---------- ЧтениеУзловDOM: the steps of ЧтениеXML over the nodes of a document ----------
function ndSteps(node) {
  const out = [];
  const go = (n, map) => {
    if (n.kind === 'doc' || n.kind === 'frag') { ndKids(n).forEach((c) => go(c, map)); return; }
    if (n.kind !== 'el') { if (n.kind !== 'dtd') out.push({ t: n.kind, name: n.name, value: n.kind === 'ent' ? '' : ndValue(n), blank: false }); return; }
    const attrs = ndAttrs(n).map((a) => ({ name: a.name, prefix: a.prefix, local: a.local, ns: a.ns, value: ndValue(a) })), own = new Map(map);
    for (const a of attrs) if (a.ns === ND_XMLNS) own.set(a.prefix ? a.local : '', a.value);
    if (n.ns && own.get(n.prefix) !== n.ns) { own.set(n.prefix, n.ns); attrs.unshift({ name: n.prefix ? 'xmlns:' + n.prefix : 'xmlns', prefix: n.prefix ? 'xmlns' : '', local: n.prefix || 'xmlns', ns: ND_XMLNS, value: n.ns }); }
    const start = { t: 'start', name: n.name, prefix: n.prefix, local: n.local, ns: n.ns, attrs, map: own };
    out.push(start);
    ndKids(n).forEach((c) => go(c, own));
    start.end = out.length;
    out.push({ t: 'end', name: n.name, prefix: n.prefix, local: n.local, ns: n.ns, map: own, attrs });
  };
  go(node, new Map());
  return out;
}
export function newDomReader(h) {
  const rec = xmlReader(h, 'ЧтениеУзловDOM');
  rec.domSteps = true;
  return rec;
}
// Before ЧтениеXML itself: what differs. undefined — the same.
DOM_EXTRA.readerMethod = (h, rec, l, args) => {
  if (l === 'открыть' || l === 'open') {
    const n = ndOf(args[0]);
    if (!n) ndBad(h, 1);
    if (n.doc.html) { rec.domOpen = false; return h.UNDEF; }
    rec.domOpen = true;
    hSet(h, rec, 'nodes', domTry(() => hostRaw(ndSteps(n))));
    hSet(h, rec, 'pos', hNum(-1));
    hSet(h, rec, 'attr', hNum(-1));
    return h.UNDEF;
  }
  if (/^(установитьстроку|setstring|открытьфайл|openfile|открытьпоток|openstream)$/.test(l)) return h.fail('Метод объекта не обнаружен', h.hostNode);
  if (l === 'закрыть' || l === 'close') return h.UNDEF;
  if (!rec.domOpen && (l === 'прочитать' || l === 'read')) h.fail('Не установлен источник XML', h.hostNode);
  return undefined;
};
DOM_EXTRA.readerGet = (h, rec, l, n) => {
  const nameless = n && /^(text|comment|cdata)$/.test(n.t);
  if (l === 'имя' || l === 'name') return nameless ? h.str('') : undefined;
  if (l === 'имеетимя' || l === 'hasname') return nameless ? h.bool(false) : undefined;
  if (l === 'локальноеимя' || l === 'localname') return nameless || (n && /^(start|end)$/.test(n.t) && !n.ns) ? h.str('') : undefined;
  return undefined;
};

// ---------- ЗаписьУзловDOM: the steps of ЗаписьXML into a fragment of the document ----------
const ND_WRITER = {
  method(h, rec, l, args) {
    if (l === 'открыть' || l === 'open') {
      const n = ndOf(args[0]);
      if (!n || n.kind !== 'doc') ndBad(h, 1);
      rec.domDoc = n.doc;
      xmlOpen(rec, { xmlIndent: null });
      rec.xmlLax = true;
      return h.UNDEF;
    }
    if (l === 'записатьбезобработки' || l === 'writeraw') h.fail('Операция не поддерживается', h.hostNode);
    if (l === 'закрыть' || l === 'close') return h.UNDEF;
    return undefined;
  },
  get(h, rec, l) {
    if (l !== 'узелdom' && l !== 'domnode') return undefined;
    if (!rec.domDoc) return h.UNDEF;
    const text = rec.xmlOut, open = (rec.xmlStack || []).length;
    if (text == null || open || text.includes('<![CDATA[')) { rec.domMade ||= { node: domAdd(h, null, { kind: 'frag', name: '#document-fragment', doc: rec.domDoc }) }; rec.domMade.text = undefined; domSet(h, rec.domMade.node, 'children', null); return (rec.domMade.rec ||= domRec(h, rec.domMade.node)); }
    if (rec.domMade && rec.domMade.text === text) return rec.domMade.rec;
    const tree = xslTreeOf(xmlNodes('<r>' + text.replace(/^<\?xml[^>]*\?>/, '').replace(/^<!DOCTYPE[^>]*>/, '') + '</r>'));
    const frag = rec.domMade ? rec.domMade.node : domAdd(h, null, { kind: 'frag', name: '#document-fragment', doc: rec.domDoc });
    ndPlant(h, frag, tree.children[0].children);
    const made = domRec(h, frag);
    rec.domMade = { text, node: frag, rec: made };
    return made;
  },
};
export const newDomNodeWriter = (h) => hostRec(h, 'ЗаписьУзловDOM', ND_WRITER, {});
// Plain nodes ({ kind, name, attrs, children, value }) as the children of a node.
function ndPlant(h, parent, list) {
  const made = list.map((x) => {
    const n = domAdd(h, parent, { kind: x.kind, name: x.name, ...(x.kind === 'el' ? { prefix: x.prefix || '', local: x.local ?? '', ns: x.ns || '' } : {}), ...(x.kind === 'dtd' ? { publicId: x.publicId, systemId: x.systemId } : {}) }, x.kind === 'el' || x.kind === 'dtd' ? undefined : x.value ?? '');
    if (x.kind === 'el') {
      domSet(h, n, 'attrs', x.attrs.map((a) => domAdd(h, n, { kind: 'attr', name: a.name, prefix: a.prefix || '', local: a.local ?? a.name, ns: a.ns || '' }, a.value)));
      ndPlant(h, n, x.children);
    }
    return n;
  });
  domSet(h, parent, 'children', made);
}
// A node of a document as a plain tree.
function ndPlain(n, parent = null) {
  if (n.kind !== 'el' && n.kind !== 'doc' && n.kind !== 'frag') return { kind: n.kind, name: n.name, local: n.local, value: n.kind === 'dtd' || n.kind === 'ent' ? '' : ndValue(n), parent };
  const out = { kind: n.kind, name: n.name, prefix: n.prefix, local: n.local, ns: n.ns, parent };
  out.attrs = ndAttrs(n).map((a) => ({ kind: 'attr', name: a.name, prefix: a.prefix, local: a.local, ns: a.ns, value: ndValue(a), parent: out }));
  out.children = ndKids(n).map((c) => ndPlain(c, out));
  return out;
}

// ---------- HTML ----------
const ND_HTML_READER = {
  method(h, rec, l, args) {
    if (l === 'установитьстроку' || l === 'setstring') { const t = hStr(args[0]); hSet(h, rec, 'text', t == null ? null : hostRaw(t)); return h.UNDEF; }
    if (l === 'закрыть' || l === 'close') { hSet(h, rec, 'text', hostRaw(false)); return h.UNDEF; }
    // Files and streams: 1C itself refused them in a check, what it does is not known.
    if (/^(открытьфайл|openfile|открытьпоток|openstream)$/.test(l)) { hSet(h, rec, 'text', null); return h.UNDEF; }
    return undefined;
  },
};
export const newHtmlReader = (h) => hostRec(h, 'ЧтениеHTML', ND_HTML_READER, { text: hostRaw(false) });
function ndHtmlDocument(h, tree) {
  const rec = newDomDocument(h);
  rec.type = rec.shown = 'ДокументHTML';
  rec.dom.html = true;
  ndPlant(h, rec.domNode, tree.children);
  return rec;
}
export function newHtmlDocument(h, args) {
  if (hOk(args[0]) && hStr(args[0]) == null) return null;
  const given = hOk(args[0]) ? { kind: 'dtd', name: 'html', publicId: args[0].v } : null;
  const tree = htmlParse('');
  if (given) tree.children = [given];
  tree.children.push({ kind: 'el', name: 'html', attrs: [], children: [] });
  return ndHtmlDocument(h, tree);
}
DOM_EXTRA.build = (h, reader) => {
  if (!reader || reader.host !== ND_HTML_READER) return undefined;
  const text = hRaw(reader, 'text');
  if (text === false) h.fail('Ошибка при вызове метода контекста (Прочитать)', h.hostNode);
  return text === undefined ? null : ndHtmlDocument(h, htmlParse(text));
};
DOM_EXTRA.typeOf = (n) => (n.kind === 'el' ? htmlClass(n.name.toLowerCase()) : n.kind === 'attr' ? 'АтрибутHTML' : null);
const ndFind = (doc, test) => domAll(doc.rec.domNode, (x) => x.kind === 'el' && test(x.name.toLowerCase(), x));
const ndGive = (n, name) => { const a = ndAttrs(n).find((x) => x.name === name); return a ? ndValue(a) : null; };
const ndCollection = (h, find) => domList(h, 'КоллекцияЭлементовHTML', null, () => domTry(find));
const ndPut = (h, n, name, value) => {
  const a = ndAttrs(n).find((x) => x.name === name);
  if (a) domSet(h, a, 'value', value); else domSet(h, n, 'attrs', [...ndAttrs(n), domAdd(h, n, { kind: 'attr', name, local: name, prefix: '', ns: '' }, value)]);
};
const ND_HTML_LISTS = { 'формы': 'form', forms: 'form', 'ссылки': 'area', links: 'area', 'якоря': 'a', anchors: 'a', 'картинки': 'img', images: 'img', 'аплеты': 'applet', applets: 'applet' };
DOM_EXTRA.get = (h, rec, l, n) => {
  if (!n.doc.html) return undefined;
  if (l === 'дочерниеузлы' || l === 'childnodes') return domList(h, 'СписокУзловHTML', null, () => domTry(() => ndKids(n)));
  if (n.kind === 'el' && (l === 'атрибуты' || l === 'attributes')) return Object.assign(domList(h, 'КоллекцияАтрибутовHTML', null, () => domTry(() => ndAttrs(n))), { domOwner: n });
  if (n.kind === 'doc') {
    if (Object.hasOwn(ND_HTML_LISTS, l)) return ndCollection(h, () => ndFind(n.doc, (t) => t === ND_HTML_LISTS[l]));
    if (l === 'тело' || l === 'body') return domRec(h, ndFind(n.doc, (t) => t === 'body' || t === 'frameset')[0]);
    if (l === 'заголовок' || l === 'title') { const t = ndFind(n.doc, (x) => x === 'title')[0]; return h.str(t ? ndSure(domText(t)) : ''); }
    return l === 'домен' || l === 'domain' || l === 'url' || l === 'отношение' || l === 'referrer' ? h.str('') : undefined;
  }
  if (n.kind !== 'el') return undefined;
  const m = htmlMember(n.name.toLowerCase(), l);
  if (!m) return undefined;
  if (m.attr === 'cells') return ndCollection(h, () => ndKids(n).filter((x) => /^t[dh]$/i.test(x.name)));
  if (m.attr === 'rowindex') { let t = ndUp(n); while (t && t.kind === 'el' && !/^table$/i.test(t.name)) t = ndUp(t); return h.num(t && t.kind === 'el' ? domAll(t, (x) => /^tr$/i.test(x.name)).indexOf(n) : -1); }
  if (m.attr === 'cellindex') return h.num(-1);
  if (m.attr === 'elements' || m.attr === 'length') {
    const find = () => { const all = domAll(n, (x) => /^(input|button|textarea|object)$/i.test(x.name)); if (all.some((x) => !/^input$/i.test(x.name))) throw new DomUnknown(); return all; };
    return m.attr === 'length' ? h.num(find().length) : ndCollection(h, find);
  }
  if (m.attr === 'text') return h.str(ndSure(domText(n)));
  const v = ndGive(n, m.odd ? m.attr.toLowerCase() : m.attr) ?? ndGive(n, m.attr.toLowerCase());
  if (m.kind === 'b') return h.bool(v !== null);
  if (m.kind === 'n') return h.num(v === null ? 0 : parseInt(v, 10) || 0);
  return h.str(v ?? '');
};
DOM_EXTRA.set = (h, rec, l, value, n) => {
  if (!n.doc.html) return false;
  if (n.kind === 'doc' && (l === 'заголовок' || l === 'title')) {
    const t = ndFind(n.doc, (x) => x === 'title')[0];
    if (t) domSet(h, t, 'children', hStr(value) == null ? null : [domAdd(h, t, { kind: 'text', name: '#text' }, value.v)]);
    return true;
  }
  const m = n.kind === 'el' ? htmlMember(n.name.toLowerCase(), l) : null;
  if (!m) return false;
  if (m.closed) h.fail('Поле объекта недоступно для записи', h.hostNode);
  if (m.attr === 'text') { ndPlant(h, n, [{ kind: 'text', name: '#text', value: hStr(value) ?? '' }]); return true; }
  const text = m.kind === 'b' ? (value.k === 'bool' ? String(value.v) : null) : m.kind === 'n' ? (value.k === 'num' ? h.numText(value) : null) : hStr(value);
  if (text == null) { if (value.k === 'unknown') domSet(h, n, 'attrs', null); else ndBad(h, 1); return true; }
  ndPut(h, n, m.attr, text);
  return true;
};
DOM_EXTRA.method = (h, rec, l, args, n) => {
  const doc = n.kind === 'doc', s = (i) => hStr(args[i]);
  switch (l) {
    case 'вычислитьвыражениеxpath': case 'evaluatexpathexpression':
      if (n.doc.html) return h.fail('Метод объекта не обнаружен (ВычислитьВыражениеXPath)', h.hostNode);
      return ndXPath(h, s(0), ndOf(args[1]), args[2], args[3]);
    case 'создатьвыражениеxpath': case 'createxpathexpression': { if (!doc || n.doc.html) return undefined; if (s(0) == null) return null; const r = hostRec(h, 'ВыражениеXPath', ND_EXPRESSION, {}); r.text = s(0); r.resolver = args[1]; return r; }
    case 'создатьобходдерева': case 'createtreewalker': case 'создатьитераторузлов': case 'createnodeiterator': { const root = ndOf(args[0]); return !doc ? undefined : root ? ndWalk(h, root, null, /обход|walker/.test(l)) : ndBad(h, 1); }
    default:
  }
  if (!n.doc.html) return undefined;
  if (l === 'получитьэлементыпоимени' || l === 'getelementbytagname' || l === 'getelementsbytagname') { const name = s(0) == null ? null : s(0).toLowerCase(); return name == null ? null : domList(h, 'СписокЭлементовHTML', domAll(n, (x) => x.kind === 'el' && (name === '*' || x.name.toLowerCase() === name))); }
  if (doc && (l === 'получитьэлементпоидентификатору' || l === 'getelementbyid')) return s(0) == null ? null : domRec(h, ndFind(n.doc, (t, x) => ndGive(x, 'id') === s(0))[0]);
  if (doc && (l === 'извлечьтолькотекст' || l === 'extractplaintext')) { if (hOk(args[0])) return null; const b = ndFind(n.doc, (t) => t === 'body')[0]; return h.str(b ? ndSure(domText(b)) : ''); }
  if (doc && (l === 'создатьэлемент' || l === 'createelement')) return s(0) == null || hOk(args[1]) ? null : domRec(h, domAdd(h, null, { kind: 'el', name: s(0), local: '', prefix: '', ns: '', doc: n.doc }));
  return undefined;
};

// ЗаписьHTML: the text so far; ЗаписьDOM writes to it.
const ND_HTML_WRITER = {
  method(h, rec, l, args) {
    if (l === 'установитьстроку' || l === 'setstring') { if (args.length) h.fail('Слишком много фактических параметров', h.hostNode); rec.target = null; hSet(h, rec, 'out', hostRaw('')); return h.UNDEF; }
    if (/^(открытьфайл|openfile)$/.test(l)) { rec.target = hStr(args[0]); rec.enc = hOk(args[1]) ? args[1] : null; hSet(h, rec, 'out', rec.target == null ? null : hostRaw('')); return h.UNDEF; }
    if (/^(открытьпоток|openstream)$/.test(l)) { hSet(h, rec, 'out', null); return h.UNDEF; }
    if (l !== 'закрыть' && l !== 'close') return undefined;
    const t = hRaw(rec, 'out');
    hSet(h, rec, 'out', hostRaw(false));
    if (t === false) return h.UNDEF;
    if (rec.target != null) { h.writeText(rec.target, t ?? null, rec.enc || h.UNDEF); rec.target = null; return h.UNDEF; }
    return t === undefined ? null : h.str(t);
  },
};
export const newHtmlWriter = (h) => hostRec(h, 'ЗаписьHTML', ND_HTML_WRITER, { out: hostRaw(false) });
DOM_EXTRA.write = (h, n, w) => {
  if (w.host !== ND_HTML_WRITER) return undefined;
  const out = hRaw(w, 'out');
  if (out === false) return h.UNDEF;
  const text = domTry(() => (n.kind === 'doc' && !n.doc.html ? '<?xml version="1.0" encoding="UTF-8"?>' : '') + htmlWrite(n, { kids: ndKids, attrs: (x) => ndAttrs(x).map((a) => [a.name, ndValue(a)]), value: ndValue }));
  hSet(h, w, 'out', out === undefined || text === null ? null : hostRaw(out + text));
  return h.UNDEF;
};

// ---------- ПреобразованиеXSL, ПреобразованиеККаноническомуXML ----------
// The tree of a reader, of a node or of a text; null — not known.
function ndTree(h, x) {
  if (ndOf(x)) return domTry(() => { const n = ndOf(x), t = ndPlain(n); return n.kind === 'doc' ? t : { kind: 'doc', name: '#document', attrs: [], children: [t], parent: null }; });
  const st = xmlReaderAt(h, x);
  if (!st) return null;
  const part = st.nodes.slice(st.pos, st.nodes[st.pos].end + 1);
  const all = st.pos <= st.nodes.findIndex((n) => n.t === 'start') ? st.nodes : part;
  xmlReaderPass(h, x, st, true);
  return xslTreeOf(all);
}
const ndXslText = (h, t) => { const nodes = xmlNodes(t), bad = nodes.find((n) => n.t === 'error'); if (bad) h.fail((bad.tag ? bad.text.replace(/\n[^\n]*\n$/, "\nCouldn't find end of Start Tag " + bad.tag) : bad.text).trim(), h.hostNode); return xslTreeOf(nodes); };
const ndXsl = (h, work) => { try { return work(); } catch (e) { if (e instanceof XslUnknown || e instanceof DomUnknown) return null; if (e instanceof XslError) return h.fail(e.message, h.hostNode); throw e; } };
const ND_XSL = {
  method(h, rec, l, args) {
    const load = (tree) => { hSet(h, rec, 'sheet', tree ? ndXsl(h, () => hostRaw(xslCompile(tree))) : null); return h.UNDEF; };
    switch (l) {
      case 'загрузитьтаблицустилейxslизстроки': case 'loadxslstylesheetfromstring': return load(hStr(args[0]) == null ? null : ndXslText(h, args[0].v));
      case 'загрузитьтаблицустилейxslизузла': case 'loadxslstylesheetfromnode': case 'загрузитьтаблицустилейxsl': case 'loadxslstylesheet': return load(ndTree(h, args[0]));
      case 'загрузитьтаблицустилейxslизфайла': case 'loadxslstylesheetfromfile': { const t = h.hostText(args[0], 'utf-8', 'xml'); return load(t == null ? null : ndXslText(h, t)); }
      case 'очистить': case 'clear': hSet(h, rec, 'sheet', hostRaw(false)); hSet(h, rec, 'given', hostRaw(new Map())); return h.UNDEF;
      case 'добавитьпараметр': case 'addparameter': {
        const given = hRaw(rec, 'given'), two = args.length > 2, name = hStr(args[two ? 1 : 0]), v = args[args.length - 1];
        const text = v && v.k === 'num' ? h.numText(v) : hStr(v);
        hSet(h, rec, 'given', given && name != null && text != null && !two ? hostRaw(new Map(given).set(name, text)) : null);
        return h.UNDEF;
      }
      case 'удалитьпараметр': case 'removeparameter': { const given = hRaw(rec, 'given'), name = hStr(args[0]); if (!given || name == null || hOk(args[1])) { hSet(h, rec, 'given', null); return h.UNDEF; } const m = new Map(given); m.delete(name); hSet(h, rec, 'given', hostRaw(m)); return h.UNDEF; }
      default:
    }
    const from = /^(преобразовать|transform)(из|from)?(строки|string|узла|node|файла|file)?$/.exec(l);
    if (!from) return undefined;
    const sheet = hRaw(rec, 'sheet'), given = hRaw(rec, 'given'), to = hOk(args[1]) ? args[1] : null;
    if (sheet === false) h.fail('Ошибка при вызове метода контекста (' + h.hostNode.callee.name + ')', h.hostNode);
    let tree = null;
    if (/^(строки|string)$/.test(from[3] || '')) tree = hStr(args[0]) == null ? null : ndXslText(h, args[0].v);
    else if (/^(файла|file)$/.test(from[3] || '')) { const t = h.hostText(args[0], 'utf-8', 'xml'); tree = t == null ? null : ndXslText(h, t); } else tree = ndTree(h, args[0]);
    const out = sheet && given && tree ? ndXsl(h, () => { const r = xslRun(sheet, tree, given); return to ? r : xslWrite(sheet, r); }) : null;
    if (!to) return out === null ? null : h.str(out);
    if (to.xmlOut === undefined) { if (to.host !== ND_HTML_WRITER) return null; hSet(h, to, 'out', null); return h.UNDEF; }
    if (out === null) { xmlWriteBlock(to, null); return h.UNDEF; }
    const r = xmlWriting(to, (w) => {
      const write = (n) => {
        if (n.kind === 'text') return w.text(n.value);
        if (n.kind === 'comment') return w.comment(n.value);
        if (n.kind === 'pi') return w.instruction(n.name, n.value);
        w.start(n.name, '', true);
        for (const a of n.attrs) if (a.ns === ND_XMLNS) w.mapping(a.prefix ? a.local : '', a.value); else w.attribute(a.name, '', a.value);
        n.children.forEach(write);
        return w.end();
      };
      // The declaration of a result says it has no document type of its own.
      if (to.host !== ND_WRITER) { w.declaration(); to.xmlOut = to.xmlOut.replace(/\?>$/, ' standalone="no"?>'); }
      out.children.forEach(write);
      return undefined;
    });
    if (r && r.k === 'error') h.fail(r.text, h.hostNode);
    return h.UNDEF;
  },
};
export const newXslTransform = (h) => hostRec(h, 'ПреобразованиеXSL', ND_XSL, { sheet: hostRaw(false), given: hostRaw(new Map()) });
const ND_CANON = {
  method(h, rec, l, args) {
    if (!/^(канонизироватьвстроку|canonicalizetostring)$/.test(l)) return undefined;
    const n = ndOf(args[0]);
    if (!n) { if (args[0] && args[0].k !== 'unknown') ndBad(h, 1); return null; }
    return args.slice(1).some(hOk) ? null : domTry(() => h.str(xslCanonical(ndPlain(n))));
  },
};
export const newCanonicalizer = (h) => hostRec(h, 'ПреобразованиеККаноническомуXML', ND_CANON, {});
