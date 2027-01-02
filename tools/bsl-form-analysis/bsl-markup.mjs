// ЗаписьXML, ЗаписьJSON and ЧтениеJSON by steps, as 1C 8.5.4 does them (every rule is recorded
// in 1C). The state lives in the record: xmlOut, jsonOut — the text so far, null when it is not
// known, undefined when the writer is not open; jsonText — the text read, by the same rule.
import { jsonOf, jsonKey, JSON_DEFAULT, numberIn } from './bsl-builtins.mjs';

const MK_UNDEF = { k: 'undef' };
const mkError = (text) => ({ k: 'error', text });

// ---------- ЗаписьXML ----------
const MK_ORDER = 'Ошибочный порядок записи XML', MK_NAME = 'Недопустимое имя XML';
const MK_SPACE = 'http://www.w3.org/XML/1998/namespace';
const mkNamed = (t) => /^[\p{L}_:][\p{L}\p{N}\p{M}_.\-·:]*$/u.test(t);
const MK_TEXT = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const MK_ATTR = (t) => MK_TEXT(t).replace(/"/g, '&quot;');
class MarkupError extends Error {}
class MarkupUnknown extends Error {}
const mkFail = (text) => { throw new MarkupError(text); };
// eslint-disable-next-line no-control-regex
const mkChars = (t) => { const bad = /[\x00-\x08\x0b\x0c\x0e-\x1f]/.exec(t); if (bad) mkFail('Текст XML содержит недопустимый символ в позиции ' + bad.index + ' :\n' + t); return t; };

export function xmlOpen(rec, params) {
  Object.assign(rec, { xmlOut: '', xmlStack: [], xmlIndent: '\t', xmlEncoding: null, xmlVersion: '1.0', xmlSplit: false, xmlAny: false, xmlStage: 0, xmlBreak: false }, params);
}

// The steps of writing; one out of order raises MarkupError.
export function xmlSteps(rec) {
  const stack = rec.xmlStack, top = () => stack[stack.length - 1];
  // The prefix of a namespace seen from here; of one declared twice at a level the first counts.
  const prefixOf = (ns, named) => {
    if (ns === MK_SPACE) return 'xml';
    const taken = new Set();
    for (let i = stack.length - 1; i >= 0; i--) {
      const own = new Set(), maps = mkSorted(stack[i].maps);
      for (const [p, uri] of maps) { if (uri === ns && (p || !named) && !taken.has(p) && !own.has(p)) return p; own.add(p); }
      for (const p of own) taken.add(p);
    }
    return null;
  };
  // The start tag is written with what follows it: the namespaces by prefix, then the attributes.
  const flush = (end) => {
    const t = top();
    if (!t || !t.open) return;
    let n = 0;
    const named = (x, attr) => {
      if (!x.ns) return x.name;
      let p = prefixOf(x.ns, attr);
      if (p == null) t.maps.push([p = 'd' + stack.length + 'p' + ++n, x.ns]);
      return p ? p + ':' + x.name : x.name;
    };
    const attrs = t.attrs.map((a) => named(a, true) + '="' + MK_ATTR(a.value) + '"');
    t.tag = named(t, false);
    const all = [...mkSorted(t.maps).map(([p, uri]) => 'xmlns' + (p ? ':' + p : '') + '="' + MK_ATTR(uri) + '"'), ...attrs];
    const gap = rec.xmlSplit && rec.xmlIndent !== null ? '\n' + rec.xmlIndent.repeat(stack.length + 1) : ' ';
    rec.xmlOut += '<' + t.tag + (all.length ? ' ' + all.join(gap) : '') + end;
    t.open = false;
  };
  const inner = () => { const t = top(); if (t && t.attr) mkFail(MK_ORDER); flush('>'); return t; };
  // A node begins a line; not after a text with a line break.
  const line = () => { if (rec.xmlIndent !== null && !rec.xmlBreak && (stack.length || rec.xmlAny)) rec.xmlOut += '\n' + rec.xmlIndent.repeat(stack.length); };
  const node = (text, last = 'node') => { const t = inner(); line(); if (t) t.last = last; rec.xmlOut += text; rec.xmlAny = true; };
  const opened = () => { const t = top(); if (!t || !t.open || t.attr) mkFail(MK_ORDER); return t; };
  const name = (t) => { if (!mkNamed(t)) mkFail(MK_NAME); return t; };
  const steps = {
    prefixOf,
    scope(p) { for (let i = stack.length - 1; i >= 0; i--) { const m = stack[i].maps.find(([x]) => x === p); if (m) return m[1]; } return null; },
    lines(list) { const t = inner(); for (const x of list) { line(); rec.xmlBreak = false; rec.xmlAny = true; rec.xmlOut += rec.xmlIndent === null ? x.replace(/^\t+/, '') : x.replace(/^\t+/, (m) => rec.xmlIndent.repeat(m.length)); } if (t) t.last = 'node'; if (!t) rec.xmlStage = 3; },
    declaration() {
      if (rec.xmlAny || stack.length) mkFail(MK_ORDER);
      rec.xmlOut += '<?xml version="' + rec.xmlVersion + '"' + (rec.xmlEncoding ? ' encoding="' + rec.xmlEncoding + '"' : '') + '?>';
      rec.xmlAny = true;
    },
    doctype(own, open, system, inside) {
      if (stack.length || rec.xmlStage) mkFail(MK_ORDER);
      rec.xmlStage = 1;
      node('<!DOCTYPE ' + name(own) + (open ? ' PUBLIC "' + open + '"' + (system == null ? '' : ' "' + system + '"') : system ? ' SYSTEM "' + system + '"' : '') + (inside ? ' [' + inside + ']' : '') + '>');
    },
    start(own, ns = '', tag = false) {
      if (!tag) { name(own); if (ns && own.includes(':') && !rec.xmlLax) mkFail(MK_NAME); }
      if (!stack.length && rec.xmlStage > 1) mkFail(MK_ORDER);
      node('');
      rec.xmlStage = 2;
      rec.xmlBreak = false;
      stack.push({ name: own, ns, open: true, attrs: [], maps: [], last: null });
    },
    end() {
      const t = top();
      if (!t || t.attr) mkFail(MK_ORDER);
      if (t.open) { flush('/>'); stack.pop(); } else {
        stack.pop();
        if (t.last !== 'text') line();
        rec.xmlOut += '</' + t.tag + '>';
      }
      rec.xmlBreak = false;
      if (!stack.length) rec.xmlStage = 3;
    },
    attribute(own, ns, value) {
      const t = opened();
      name(own);
      if (ns && own.includes(':')) mkFail(MK_NAME);
      mkChars(value);
      if (t.attrs.some((a) => a.name === own && a.ns === ns)) mkFail('Дублирование атрибута');
      t.attrs.push({ name: own, ns, value });
    },
    attributeStart(own, ns) { steps.attribute(own, ns, ''); top().attr = { at: top().attrs.length - 1, value: '' }; },
    attributeEnd() { const t = top(); if (!t || !t.attr) mkFail(MK_ORDER); t.attrs[t.attr.at].value = t.attr.value; t.attr = null; },
    mapping(p, uri) {
      const t = opened();
      if (p && (!mkNamed(p) || p.includes(':'))) mkFail('Ошибка установки соответствия префикса и URI пространства имен - \n\tпрефикс: ' + p + '\n\tURI пространства имен: ' + uri + '\n[xml2 - src\\xml2\\src\\XMLImpl.cpp (1695)]');
      if (!t.maps.some(([x, y]) => x === p && y === uri)) t.maps.push([p, uri]);
    },
    text(v) {
      const t = top();
      if (!t && rec.xmlLax) return;
      if (!t) mkFail(MK_ORDER);
      mkChars(v);
      if (t.attr) { t.attr.value += v; return; }
      if (!v) return;
      flush('>');
      t.last = 'text';
      rec.xmlBreak = v.includes('\n');
      rec.xmlOut += MK_TEXT(v);
    },
    entity(own) {
      const t = top();
      if (!t) mkFail(MK_ORDER);
      name(own);
      if (t.attr) { if (!(own in MK_ENTITY)) throw new MarkupUnknown(); t.attr.value += MK_ENTITY[own]; return; }
      flush('>');
      t.last = 'text';
      rec.xmlBreak = false;
      rec.xmlOut += '&' + own + ';';
    },
    cdata(v) {
      if (!stack.length) mkFail(MK_ORDER);
      if (v.includes(']]>')) { if (!/^[^\]]*\]\]>[^\]]*$/.test(v)) throw new MarkupUnknown(); v = v.replace(']]>', ']]]><![CDATA['); }
      node('<![CDATA[' + v + ']]>', 'text');
    },
    comment(v) { node('<!--' + v + '-->'); },
    instruction(own, data) { name(own); if (/^xml$/i.test(own)) mkFail('Неправильный адрес инструкции обработки: ' + own); node('<?' + own + (data ? ' ' + data : '') + '?>'); rec.xmlBreak = false; },
    // A raw text is no node: it changes nothing but the end of its element.
    raw(v) { const t = top(); if (t) { t.attr = null; flush('>'); t.last ||= 'node'; } rec.xmlOut += v; },
    close() { const t = top(); if (t) { t.attr = null; flush('>'); } const out = rec.xmlOut; rec.xmlOut = undefined; rec.xmlStack = []; return out; },
  };
  return steps;
}
const MK_ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const mkSorted = (maps) => (maps.length > 1 ? [...maps].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)) : maps);

// Свойства of a writer: what its parameters say; Отступ and ПроверятьСтруктуру are always read as Истина.
export function markupProperty(h, rec, l) {
  const json = /json/i.test(rec.type), writer = /запись|writer/i.test(rec.type);
  const name = MK_PROPS.get(l);
  if (!writer || !name || (name === 'check') !== (json && name === 'check')) return undefined;
  if (name !== 'settings') return json === (name === 'check') ? { k: 'bool', v: true } : undefined;
  if (json) return rec.jsonFmt === null ? null : h.settings('ПараметрыЗаписиJSON', { jsonFmt: rec.jsonFmt || JSON_DEFAULT });
  return rec.xmlOut === null ? null : h.settings('ПараметрыЗаписиXML', { xmlParams: { encoding: rec.xmlEncoding || '', version: rec.xmlVersion || '1.0', split: !!rec.xmlSplit, indent: rec.xmlIndent === undefined ? '\t' : rec.xmlIndent } });
}
const MK_PROPS = new Map(Object.entries({ параметры: 'settings', settings: 'settings', отступ: 'indent', indent: 'indent', проверятьструктуру: 'check', validatestructure: 'check' }));
// The properties of ПараметрыЗаписиJSON and ПараметрыЗаписиXML.
export function markupSettings(rec, l) {
  const s = (v) => ({ k: 'str', v }), b = (v) => ({ k: 'bool', v: !!v }), x = rec.xmlParams, j = rec.jsonFmt;
  if (x) {
    switch (l) {
      case 'кодировка': case 'encoding': return s(x.encoding);
      case 'версия': case 'version': return s(x.version);
      case 'отступ': case 'indent': return b(x.indent !== null);
      case 'отступатрибутов': case 'indentattributes': return b(x.split);
      case 'символыотступа': case 'indentchars': return x.indent === null ? null : s(x.indent);
      default: return undefined;
    }
  }
  if (!j) return undefined;
  const marks = j.escape ? j.escape.source : '';
  switch (l) {
    case 'переносстрок': case 'newlines': return { k: 'enum', text: 'ПереносСтрокJSON.' + (j.lines || (j.nl === '\r\n' ? 'Авто' : j.nl ? 'Unix' : 'Нет')) };
    case 'символыотступа': case 'paddingsymbols': return s(j.indent);
    case 'использоватьдвойныекавычки': case 'usedoublequotes': return b(!j.quote);
    case 'экранированиесимволов': case 'escapecharacters': return { k: 'enum', text: 'ЭкранированиеСимволовJSON.' + (j.ascii ? 'СимволыВнеASCII' : j.planes ? 'СимволыВнеBMP' : 'Нет') };
    case 'экранироватьугловыескобки': case 'escapeanglebrackets': return b(marks.includes('<'));
    case 'экранироватьразделителистрок': case 'escapelineterminators': return b(!j.bare);
    case 'экранироватьамперсанд': case 'escapeampersand': return b(marks.includes('&'));
    case 'экранироватьодинарныекавычки': case 'escapesinglequotes': return b(marks.includes("'") && !j.quote);
    case 'экранироватьслеш': case 'escapeslash': return b(j.slash);
    default: return undefined;
  }
}

// Steps of an open writer done by `work`: an error of 1C, or null when the text is not known after them.
export function xmlWriting(rec, work) {
  if (rec.xmlOut === undefined) return mkError('Не установлен приемник XML');
  if (rec.xmlOut === null) return null;
  try { const r = work(xmlSteps(rec)); return r === undefined ? MK_UNDEF : r; } catch (e) {
    if (e instanceof MarkupError) return mkError(e.message);
    if (!(e instanceof MarkupUnknown)) throw e;
    rec.xmlOut = null;
    return null;
  }
}

const MK_STEPS = new Map(Object.entries({
  'записатьобъявлениеxml writexmldeclaration': (w) => w.declaration(),
  'записатьтипдокумента writedoctype': (w, s, has) => (has(1) && !has(2) ? mkFail('Недостаточно фактических параметров') : has(3) ? w.doctype(s(0), s(1), s(2), s(3)) : w.doctype(s(0), '', s(1), s(2))),
  'записатьначалоэлемента writestartelement': (w, s, has) => w.start(s(0), has(1) ? s(1) : ''),
  'записатьконецэлемента writeendelement': (w) => w.end(),
  'записатьатрибут writeattribute': (w, s, has) => (has(2) ? w.attribute(s(0), s(1), s(2)) : w.attribute(s(0), '', s(1))),
  'записатьначалоатрибута writestartattribute': (w, s, has) => w.attributeStart(s(0), has(1) ? s(1) : ''),
  'записатьконецатрибута writeendattribute': (w) => w.attributeEnd(),
  'записатьсоответствиепространстваимен writenamespacemapping': (w, s) => w.mapping(s(0), s(1)),
  'записатьтекст writetext': (w, s) => w.text(s(0)),
  'записатьссылкунасущность writeentityreference': (w, s) => w.entity(s(0)),
  'записатьсекциюcdata writecdatasection': (w, s) => w.cdata(s(0)),
  'записатькомментарий writecomment': (w, s) => w.comment(s(0)),
  'записатьинструкциюобработки writeprocessinginstruction': (w, s) => w.instruction(s(0), s(1)),
  'записатьбезобработки writeraw': (w, s) => w.raw(s(0)),
  'найтипрефикс lookupprefix': (w, s) => { if (!s(0)) mkFail("Недопустимое значение параметра (параметр номер '1')"); const p = w.prefixOf(s(0), false); return p == null || s(0) === MK_SPACE ? MK_UNDEF : { k: 'str', v: p }; },
}).flatMap(([names, step]) => names.split(' ').map((n) => [n, step])));

// A method of ЗаписьXML: its value, {k:'error'}, null — not known; undefined — not a method of writing.
export function xmlWriteMethod(rec, l, args) {
  const given = (i) => !!args[i] && !args[i].omitted;
  const str = (i) => { const x = args[i]; if (!x || x.omitted) return ''; if (x.k !== 'str') throw new MarkupUnknown(); return x.v; };
  if (l === 'установитьстроку' || l === 'setstring') {
    if (rec.xmlOut != null && (rec.xmlOut || rec.xmlStack.length) && !rec.toFile) return mkError('Операция не может быть выполнена в процессе записи');
    const p = args[0];
    if (!given(0) || p.k === 'undef') xmlOpen(rec);
    else if (p.k === 'str') xmlOpen(rec, { xmlEncoding: p.v });
    else if (p.k === 'rec' && p.xmlParams) xmlOpen(rec, { xmlIndent: p.xmlParams.indent, xmlEncoding: p.xmlParams.encoding, xmlVersion: p.xmlParams.version, xmlSplit: p.xmlParams.split });
    else xmlOpen(rec, { xmlOut: null });
    return MK_UNDEF;
  }
  if (l === 'закрыть' || l === 'close') {
    if (rec.xmlOut === undefined) return MK_UNDEF;
    if (rec.xmlOut === null) { rec.xmlOut = undefined; return null; }
    return { k: 'str', v: xmlSteps(rec).close() };
  }
  const step = MK_STEPS.get(l);
  return step ? xmlWriting(rec, (w) => step(w, str, given)) : undefined;
}

// Whole elements written by the platform itself (СериализаторXDTO, ФабрикаXDTO): their lines,
// each indented by tabs of its own depth; null leaves the text unknown.
export function xmlWriteBlock(rec, lines) {
  if (rec.xmlOut == null) return;
  if (!lines || xmlWriting(rec, (w) => w.lines(lines)) === null) rec.xmlOut = null;
}

// ---------- ЗаписьJSON ----------
const MK_JSON_ORDER = 'Неверный порядок записи JSON';
const MK_JSON_STEPS = new Map(Object.entries({
  'записатьначалообъекта writestartobject': 'open{', 'записатьначаломассива writestartarray': 'open[',
  'записатьконецобъекта writeendobject': 'end{', 'записатьконецмассива writeendarray': 'end[',
  'записатьимясвойства writepropertyname': 'name', 'записатьзначение writevalue': 'value', 'записатьбезобработки writeraw': 'raw',
}).flatMap(([names, step]) => names.split(' ').map((n) => [n, step])));

export function jsonOpen(rec, fmt) {
  // ПроверятьСтруктуру set before counts from here: names go one after another.
  Object.assign(rec, { jsonFmt: fmt, jsonOut: fmt ? '' : null, jsonStack: [], jsonDone: false, jsonLoose: !!rec.jsonFree });
}
// The text of a value put in its place; an error when none is waited for.
export function jsonPut(rec, text) {
  const fmt = rec.jsonFmt || JSON_DEFAULT, stack = rec.jsonStack || (rec.jsonStack = []), top = stack[stack.length - 1];
  if (!top) { if (rec.jsonDone) return mkError(MK_JSON_ORDER); rec.jsonDone = true; rec.jsonOut += text; return MK_UNDEF; }
  const pad = fmt.nl && fmt.indent ? fmt.nl + fmt.indent.repeat(stack.length) : fmt.nl;
  const own = fmt.nl && fmt.indent && stack.length ? text.split(fmt.nl).join(pad) : text;
  if (top.object) { if (!top.name) return mkError(MK_JSON_ORDER); top.name = false; rec.jsonOut += own; return MK_UNDEF; }
  rec.jsonOut += (top.count++ ? ',' : '') + pad + own;
  return MK_UNDEF;
}
export function jsonWrite(rec, l, args, force) {
  const step = MK_JSON_STEPS.get(l);
  if (l === 'закрыть' || l === 'close') {
    const out = rec.jsonOut;
    rec.jsonOut = undefined; rec.jsonStack = [];
    return out === undefined ? MK_UNDEF : out === null ? null : { k: 'str', v: out };
  }
  if (!step) return undefined;
  const x = args[0];
  if (step === 'value' && x && ['date', 'array', 'struct', 'type'].includes(x.k)) return mkError("Несоответствие типов (параметр номер '1')");
  if (rec.jsonOut === undefined) return mkError('Приемник данных JSON не открыт');
  if (rec.jsonOut === null) return null;
  const stack = rec.jsonStack || (rec.jsonStack = []), fmt = rec.jsonFmt || JSON_DEFAULT, top = stack[stack.length - 1];
  const lost = () => { rec.jsonOut = null; return null; }, wrong = () => mkError(MK_JSON_ORDER);
  if (rec.jsonLoose && step !== 'name') return lost();
  const pad = () => (fmt.nl ? fmt.nl + fmt.indent.repeat(stack.length) : '');
  switch (step) {
    case 'open{': case 'open[': {
      const r = jsonPut(rec, step[4]);
      if (r.k === 'error') return r;
      stack.push({ object: step === 'open{', count: 0, name: false });
      return r;
    }
    case 'end{': case 'end[':
      if (!top || top.object !== (step === 'end{') || top.name) return wrong();
      stack.pop();
      rec.jsonOut += (top.count ? pad() : '') + (top.object ? '}' : ']');
      return MK_UNDEF;
    case 'name': {
      if (!x || x.k !== 'str') return lost();
      const text = jsonKey(x.v, fmt) + (fmt.nl ? ': ' : ':');
      if (rec.jsonLoose) { if (top) return lost(); rec.jsonOut += text; return MK_UNDEF; }
      if (!top || !top.object || top.name) return wrong();
      rec.jsonOut += (top.count++ ? ',' : '') + pad() + text;
      top.name = true;
      return MK_UNDEF;
    }
    case 'raw':
      if (!x || x.k !== 'str') return lost();
      if (top && top.name) return wrong();
      // It is no value: the next one has no comma before it.
      rec.jsonOut += x.v;
      return MK_UNDEF;
    default: {
      let text = x && ['str', 'num', 'bool', 'undef', 'null'].includes(x.k) && !x.omitted ? jsonOf(x, force, fmt) : null;
      if (text != null && args[1] && args[1].k === 'bool' && args[1].v && x.k === 'num') {
        // ИспользоватьФорматСЭкспонентой: one digit, the point, the rest, E and the power.
        const m = /^(-?)0*(\d*)\.?(\d*)$/.exec(text), digits = m ? m[2] + m[3] : '', from = digits.search(/[1-9]/);
        text = from < 0 ? null : m[1] + digits[from] + '.' + digits.slice(from + 1).replace(/0+$/, '') + 'E' + (m[2].length - from - 1);
      }
      return text == null || args.length > 2 || (args[1] && args[1].k !== 'bool') ? lost() : jsonPut(rec, text);
    }
  }
}

// ---------- ЧтениеJSON ----------
// The tokens of a text with the place where each is read to (the separator after it included).
// 1C takes more than JSON has: a comma before the end, one missed, single quotes, leading zeros,
// /* */ comments, line breaks in a string. A character out of place fails when it is read.
function mkTokens(text) {
  const out = [], stack = [], length = text.length;
  let i = 0, comma = true;
  const ws = () => { while (i < length && ' \t\r\n'.includes(text[i])) i++; };
  const bad = () => { out.push({ t: 'error' }); return out; };
  const add = (t, v) => { out.push({ t, v, end: i }); };
  // After a value the spaces and the comma go with it.
  const after = () => { ws(); if (text[i] === ',' && stack.length) { i++; comma = true; } else comma = false; out[out.length - 1].end = i; };
  for (;;) {
    ws();
    if (i >= length) return out;
    const c = text[i];
    if (c === '{' || c === '[') { i++; stack.push(c); add(c === '{' ? 'НачалоОбъекта' : 'НачалоМассива'); comma = false; continue; }
    if (c === '}' || c === ']') { i++; stack.pop(); add(c === '}' ? 'КонецОбъекта' : 'КонецМассива'); after(); continue; }
    if (c === '"' || c === "'") {
      let j = i + 1, s = '';
      while (j < length && text[j] !== c) {
        if (text[j] !== '\\') { s += text[j++]; continue; }
        const e = text[j + 1], code = e === 'u' ? /^[0-9a-fA-F]{4}$/.exec(text.slice(j + 2, j + 6)) : null;
        if (e === 'u' ? !code : !/["\\/bfnrt']/.test(e || ' ')) return j + 1 >= length ? out : bad();
        s += code ? String.fromCharCode(parseInt(code[0], 16)) : { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[e] ?? e;
        j += code ? 6 : 2;
      }
      if (j >= length) return out;
      const from = i = j + 1;
      ws();
      if (text[i] === ':' && stack[stack.length - 1] === '{') { i++; add('ИмяСвойства', { k: 'str', v: s }); comma = false; } else { i = from; add('Строка', { k: 'str', v: s }); after(); }
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) return bad();
      const v = text.slice(i + 2, end);
      i = end + 2;
      add('Комментарий', { k: 'str', v });
      continue;
    }
    // A comment to the end of the line takes the value after it in 1C: not followed.
    if (c === '/' && text[i + 1] === '/') return null;
    const m = /^(-?\d+(\.\d+)?([eE][-+]?\d+)?|true|false|null)(?![\w.])/.exec(text.slice(i, i + 64));
    if (!m) return bad();
    i += m[0].length;
    if (stack[stack.length - 1] === '{') { ws(); if (text[i] === ':') return bad(); }
    if (m[0] === 'null') add('Null', { k: 'null' });
    else if (m[0] === 'true' || m[0] === 'false') add('Булево', { k: 'bool', v: m[0] === 'true' });
    else add('Число', numberIn(m[0].replace(/^(-?)0+(?=\d)/, '$1')));
    after();
  }
}
const MK_JSON_SHUT = 'Источник данных JSON не открыт', MK_JSON_STATE = 'Недопустимое состояние потока чтения JSON', MK_JSON_CHAR = 'Непредвиденный символ при чтении JSON';

// The text given: read from its beginning.
export function jsonSource(rec, text) { rec.jsonText = text; rec.jsonTokens = undefined; rec.jsonPos = -1; rec.jsonWhole = false; rec.jsonEnd = false; }
// The whole text is read at once (ПрочитатьJSON): the tokens are made only when asked about.
function mkState(rec) {
  if (rec.jsonTokens === undefined) { rec.jsonTokens = mkTokens(rec.jsonText); rec.jsonPos = rec.jsonWhole && rec.jsonTokens ? rec.jsonTokens.length - 1 : -1; rec.jsonWhole = false; }
  return rec.jsonTokens;
}
// Прочитать, Пропустить, Закрыть: a value, an error or null (unknown); undefined — not one of them.
export function jsonReadMethod(rec, l) {
  if (l === 'закрыть' || l === 'close') { jsonSource(rec, undefined); return MK_UNDEF; }
  const read = l === 'прочитать' || l === 'read';
  if (!read && l !== 'пропустить' && l !== 'skip') return undefined;
  if (rec.jsonText === undefined) return mkError(MK_JSON_SHUT);
  const tokens = rec.jsonText === null ? null : mkState(rec);
  if (!tokens) return null;
  const step = () => {
    const next = tokens[rec.jsonPos + 1];
    if (!next) { rec.jsonEnd = true; return { k: 'bool', v: false }; }
    if (next.t === 'error') return mkError(MK_JSON_CHAR);
    rec.jsonPos++;
    return { k: 'bool', v: true };
  };
  if (read || rec.jsonPos < 0) return step();
  // Пропустить: past the current value (a property's with its name), to the next token.
  let p = rec.jsonPos;
  if (tokens[p].t === 'ИмяСвойства') p++;
  if (p < tokens.length && /^Начало/.test(tokens[p].t)) {
    let depth = 0;
    for (; p < tokens.length; p++) {
      if (/^Начало/.test(tokens[p].t)) depth++;
      else if (/^Конец/.test(tokens[p].t) && --depth === 0) break;
      else if (tokens[p].t === 'error') return mkError(MK_JSON_CHAR);
    }
  }
  if (p >= tokens.length) return null;
  rec.jsonPos = p;
  return step();
}
// The current token's type, value and place: a value, an error or null; undefined — another property.
export function jsonReadProperty(rec, l) {
  const type = l === 'типтекущегозначения' || l === 'currentvaluetype', value = l === 'текущеезначение' || l === 'currentvalue';
  const line = l === 'текущаястрока' || l === 'currentline', column = l === 'текущаяпозиция' || l === 'currentposition';
  if (!type && !value && !line && !column) return undefined;
  if (rec.jsonText === undefined) return type ? MK_UNDEF : null;
  const tokens = rec.jsonText === null ? null : mkState(rec);
  if (!tokens) return null;
  const tok = rec.jsonPos >= 0 ? tokens[rec.jsonPos] : null;
  if (type) return { k: 'enum', text: 'ТипЗначенияJSON.' + (tok && !rec.jsonEnd ? tok.t : 'Ничего') };
  if (value) return tok && tok.v ? tok.v : mkError('Текущее значение JSON не может быть получено');
  const before = rec.jsonText.slice(0, tok ? tok.end : 0);
  return { k: 'num', v: line ? before.split('\n').length : before.length - before.lastIndexOf('\n') - 1 };
}
// ПрочитатьJSON of the text from the place the reader is at: {value} of plain JS, {error}, or null — not known.
// `make` builds the collections: array(items), object(pairs).
export function jsonReadValue(rec, make) {
  if (rec.jsonText === undefined) return { error: MK_JSON_SHUT };
  const tokens = rec.jsonText === null ? null : mkState(rec);
  if (!tokens) return null;
  const take = () => { const t = tokens[rec.jsonPos + 1]; if (!t) { rec.jsonEnd = true; mkFail(MK_JSON_STATE); } if (t.t === 'error') mkFail(MK_JSON_CHAR); rec.jsonPos++; return t; };
  const value = (t) => {
    if (t.t === 'НачалоМассива') {
      const items = [];
      for (;;) { const x = take(); if (x.t === 'КонецМассива') return make.array(items); if (/^(КонецОбъекта|ИмяСвойства|Комментарий)$/.test(x.t)) mkFail(MK_JSON_STATE); items.push(value(x)); }
    }
    if (t.t === 'НачалоОбъекта') {
      const pairs = [];
      for (;;) {
        const x = take();
        if (x.t === 'КонецОбъекта') return make.object(pairs);
        if (x.t !== 'ИмяСвойства') mkFail(MK_JSON_STATE);
        const v = take();
        if (/^(Конец|Имя|Комментарий)/.test(v.t)) mkFail(MK_JSON_STATE);
        pairs.push([x.v.v, value(v)]);
      }
    }
    return t.t === 'Null' ? MK_UNDEF : t.v;
  };
  try {
    const t = take();
    if (/^(ИмяСвойства|Комментарий)$/.test(t.t)) mkFail(MK_JSON_STATE);
    return { value: /^Конец/.test(t.t) ? MK_UNDEF : value(t) };
  } catch (e) { if (!(e instanceof MarkupError)) throw e; return { error: e.message }; }
}
