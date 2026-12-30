// Objects of the platform kept in memory: ТекстовыйДокумент as 1C 8.3.27 keeps
// it (bsl-builtins.1c.json). The document is its text (docText of the record;
// a template's text at first): lines end at CR LF, CR or LF, a break at the end
// starts no line; a line added or put in ends with LF.

// The lines of a text: [start, end of the line, start of the next].
function objSpans(t) {
  const out = [];
  const re = /\r\n|\r|\n/g;
  let start = 0;
  let m;
  while ((m = re.exec(t))) {
    out.push([start, m.index, m.index + m[0].length]);
    start = m.index + m[0].length;
  }
  if (start < t.length) out.push([start, t.length, t.length]);
  return out;
}

// A method of ТекстовыйДокумент over forced arguments: a value, null (the call
// stays unknown) or undefined (not one the analysis follows).
export function textDocMethod(rec, l, args) {
  const UNDEF = { k: 'undef' };
  if (rec.docText === undefined) rec.docText = rec.templateText != null ? rec.templateText : '';
  const t = rec.docText;
  const str = (i) => (args[i] && args[i].k === 'str' ? args[i].v : null);
  const int = (i) => (args[i] && args[i].k === 'num' ? Math.trunc(args[i].v) : null);
  // A change the analysis cannot follow makes the text unknown.
  const set = (text) => { rec.docText = text; rec.templateText = null; return text == null ? null : UNDEF; };
  if (t == null) return /^(установитьтекст|settext|очистить|clear)$/.test(l) ? set(l === 'очистить' || l === 'clear' ? '' : str(0)) : null;
  const add = (text, s) => (text && !/[\r\n]$/.test(text) ? text + '\n' : text) + s + '\n';
  switch (l) {
    case 'количествострок': case 'linecount': return { k: 'num', v: objSpans(t).length };
    case 'получитьстроку': case 'getline': {
      const n = int(0);
      if (n == null) return null;
      const sp = objSpans(t)[n - 1];
      return { k: 'str', v: n >= 1 && sp ? t.slice(sp[0], sp[1]) : '' };
    }
    case 'получитьтекст': case 'gettext': return { k: 'str', v: t };
    case 'установитьтекст': case 'settext': return set(str(0));
    case 'очистить': case 'clear': return set('');
    case 'добавитьстроку': case 'addline': { const s = str(0); return set(s == null ? null : add(t, s)); }
    // Before the line; after the last one — added; before the first — at the start.
    case 'вставитьстроку': case 'insertline': {
      const n = int(0), s = str(1);
      if (n == null || s == null) return set(null);
      const sp = objSpans(t);
      if (n > sp.length) return set(add(t, s));
      const at = n < 1 ? 0 : sp[n - 1][0];
      return set(t.slice(0, at) + s + '\n' + t.slice(at));
    }
    // A line out of the document: nothing changes.
    case 'заменитьстроку': case 'replaceline': {
      const n = int(0), s = str(1);
      if (n == null || s == null) return set(null);
      const sp = objSpans(t)[n - 1];
      return n >= 1 && sp ? set(t.slice(0, sp[0]) + s + '\n' + t.slice(sp[2])) : UNDEF;
    }
    case 'удалитьстроку': case 'deleteline': {
      const n = int(0);
      if (n == null) return set(null);
      const sp = objSpans(t)[n - 1];
      return n >= 1 && sp ? set(t.slice(0, sp[0]) + t.slice(sp[2])) : UNDEF;
    }
    default: return undefined;
  }
}

// ЧтениеJSON by steps: the tokens of its text (jsonTokens, made when first read)
// and the current one (jsonPos). A text broken in the middle ends the reading
// there, as in 1C; a character JSON has not fails when it is read.
function objJsonTokens(text) {
  const out = [];
  let i = 0;
  const stack = [];
  const ws = () => { while (i < text.length && ' \t\r\n'.includes(text[i])) i++; };
  // After a key the value; after a value in an object the next key.
  let expectKey = false;
  while (true) {
    ws();
    if (i >= text.length) return out;
    const c = text[i];
    const inObject = stack[stack.length - 1] === '{';
    if (c === ',' || c === ':') { i++; if (c === ',' && inObject) expectKey = true; continue; }
    if (c === '{' || c === '[') { out.push({ t: c === '{' ? 'НачалоОбъекта' : 'НачалоМассива' }); stack.push(c); expectKey = c === '{'; i++; continue; }
    if (c === '}' || c === ']') { out.push({ t: c === '}' ? 'КонецОбъекта' : 'КонецМассива' }); stack.pop(); expectKey = false; i++; continue; }
    if (c === '"') {
      let j = i + 1;
      let s = '';
      while (j < text.length && text[j] !== '"') {
        if (text[j] === '\\') {
          const e = text[j + 1];
          if (e === 'u') { s += String.fromCharCode(parseInt(text.slice(j + 2, j + 6), 16)); j += 6; continue; }
          s += { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[e] ?? e;
          j += 2;
          continue;
        }
        s += text[j++];
      }
      if (j >= text.length) return out;
      i = j + 1;
      if (inObject && expectKey) { out.push({ t: 'ИмяСвойства', v: { k: 'str', v: s } }); expectKey = false; } else out.push({ t: 'Строка', v: { k: 'str', v: s } });
      continue;
    }
    const m = /^(-?\d+(\.\d+)?([eE][-+]?\d+)?|true|false|null)/.exec(text.slice(i, i + 64));
    // A character JSON has not: reading it fails (checked in 1C).
    if (!m) { out.push({ t: 'error' }); return out; }
    i += m[0].length;
    if (m[0] === 'null') out.push({ t: 'Null', v: { k: 'null' } });
    else if (m[0] === 'true' || m[0] === 'false') out.push({ t: 'Булево', v: { k: 'bool', v: m[0] === 'true' } });
    else out.push({ t: 'Число', v: { k: 'num', v: Number(m[0]) } });
  }
}

// Прочитать and Пропустить: a value or null (unknown); undefined — not one of them.
export function jsonReadMethod(rec, l) {
  if (l !== 'прочитать' && l !== 'read' && l !== 'пропустить' && l !== 'skip') return undefined;
  if (rec.jsonText == null) return null;
  if (rec.jsonTokens === undefined) { rec.jsonTokens = objJsonTokens(rec.jsonText); rec.jsonPos = -1; }
  const tokens = rec.jsonTokens;
  if (!tokens) return null;
  if (l === 'прочитать' || l === 'read') {
    if (rec.jsonPos + 1 >= tokens.length) return { k: 'bool', v: false };
    if (tokens[rec.jsonPos + 1].t === 'error') return { k: 'error', text: 'Непредвиденный символ при чтении JSON' };
    rec.jsonPos++;
    return { k: 'bool', v: true };
  }
  // Пропустить: past the current value (a property's with its name), to the next token.
  let p = rec.jsonPos;
  if (p < 0) return null;
  if (tokens[p].t === 'ИмяСвойства') p++;
  if (p < tokens.length && /^Начало/.test(tokens[p].t)) {
    let depth = 0;
    for (; p < tokens.length; p++) {
      if (/^Начало/.test(tokens[p].t)) depth++;
      else if (/^Конец/.test(tokens[p].t) && --depth === 0) break;
    }
  }
  if (p + 1 >= tokens.length) return null;
  rec.jsonPos = p + 1;
  return { k: 'bool', v: true };
}

// ТипТекущегоЗначения and ТекущееЗначение: a value, an error or null; undefined — another property.
export function jsonReadProperty(rec, l) {
  const type = l === 'типтекущегозначения' || l === 'currentvaluetype';
  if (!type && l !== 'текущеезначение' && l !== 'currentvalue') return undefined;
  if (rec.jsonText == null || rec.jsonTokens === null) return null;
  const tok = rec.jsonTokens && rec.jsonPos >= 0 ? rec.jsonTokens[rec.jsonPos] : null;
  if (type) return { k: 'enum', text: 'ТипЗначенияJSON.' + (tok ? tok.t : 'Ничего') };
  return tok && tok.v ? tok.v : { k: 'error', text: 'Текущее значение JSON не может быть получено' };
}

// ЗаписьXML to a string as 1C 8.3.27 writes it: an element on its own line,
// indented (a tab by default, СимволыОтступа of ПараметрыЗаписиXML) and the line
// break LF; an element's text stays on its line, its end tag after it; after
// child elements, a comment or raw text the end tag goes on a line of its own;
// an element without content is <имя/>. xmlOut is the text, xmlStack the open
// elements; a step the analysis does not follow makes the text unknown (null).
const OBJ_XML_TEXT = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const OBJ_XML_ATTR = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export function xmlWriteMethod(rec, l, args) {
  const UNDEF = { k: 'undef' };
  const str = (i) => (args[i] && args[i].k === 'str' ? args[i].v : null);
  const given = (i) => args[i] && !args[i].omitted;
  if (l === 'установитьстроку' || l === 'setstring') {
    const p = args[0];
    rec.xmlStack = [];
    rec.xmlIndent = '\t';
    rec.xmlEncoding = null;
    if (!given(0)) rec.xmlOut = '';
    else if (p.k === 'str') { rec.xmlOut = ''; rec.xmlEncoding = p.v; }
    else if (p.k === 'rec' && p.xmlParams !== undefined && p.xmlParams) { rec.xmlOut = ''; rec.xmlIndent = p.xmlParams.indent; rec.xmlEncoding = p.xmlParams.encoding; }
    else rec.xmlOut = null;
    return UNDEF;
  }
  const steps = ['записатьобъявлениеxml', 'writexmldeclaration', 'записатьначалоэлемента', 'writestartelement', 'записатьконецэлемента', 'writeendelement',
    'записатьатрибут', 'writeattribute', 'записатьтекст', 'writetext', 'записатькомментарий', 'writecomment', 'записатьсекциюcdata', 'writecdatasection',
    'записатьбезобработки', 'writeraw', 'записатьсоответствиепространстваимен', 'writenamespacemapping'];
  if (l === 'закрыть' || l === 'close') return rec.xmlOut != null && !(rec.xmlStack || []).length ? { k: 'str', v: rec.xmlOut } : null;
  if (!steps.includes(l)) return undefined;
  if (rec.xmlOut == null) return null;
  const stack = rec.xmlStack;
  const top = stack[stack.length - 1];
  const lost = () => { rec.xmlOut = null; return null; };
  // The start tag still open takes its «>» before any content.
  const content = (kind) => {
    if (top && top.open) { rec.xmlOut += '>'; top.open = false; }
    if (top) top.content = kind;
  };
  // A node on a line of its own, indented by the depth.
  const line = () => (rec.xmlOut && rec.xmlIndent !== null ? '\n' + rec.xmlIndent.repeat(stack.length) : '');
  const qname = (name, ns) => {
    if (!ns) return name;
    for (let i = stack.length - 1; i >= 0; i--) {
      const prefix = [...stack[i].ns].find(([, uri]) => uri === ns);
      if (prefix) return prefix[0] ? prefix[0] + ':' + name : name;
    }
    return null;
  };
  switch (l) {
    case 'записатьобъявлениеxml': case 'writexmldeclaration':
      if (rec.xmlOut || !rec.xmlEncoding || rec.xmlIndent === null) return lost();
      rec.xmlOut = '<?xml version="1.0" encoding="' + rec.xmlEncoding + '"?>';
      return UNDEF;
    case 'записатьначалоэлемента': case 'writestartelement': {
      const name = str(0);
      if (name == null || (top && top.content === 'text')) return lost();
      const q = given(1) ? (str(1) != null ? qname(name, str(1)) : null) : name;
      if (q == null) return lost();
      content('node');
      rec.xmlOut += line() + '<' + q;
      stack.push({ name: q, open: true, content: null, ns: new Map() });
      return UNDEF;
    }
    case 'записатьатрибут': case 'writeattribute': {
      const name = str(0), value = str(1);
      if (!top || !top.open || name == null || value == null || given(2) || /[\t\r\n>]/.test(value)) return lost();
      rec.xmlOut += ' ' + name + '="' + OBJ_XML_ATTR(value) + '"';
      return UNDEF;
    }
    case 'записатьсоответствиепространстваимен': case 'writenamespacemapping': {
      const prefix = str(0), uri = str(1);
      if (!top || !top.open || prefix == null || uri == null) return lost();
      rec.xmlOut += ' xmlns' + (prefix ? ':' + prefix : '') + '="' + OBJ_XML_ATTR(uri) + '"';
      top.ns.set(prefix, uri);
      return UNDEF;
    }
    case 'записатьтекст': case 'writetext': {
      const t = str(0);
      if (t == null || !top || top.content === 'node') return lost();
      content('text');
      rec.xmlOut += OBJ_XML_TEXT(t);
      return UNDEF;
    }
    case 'записатьсекциюcdata': case 'writecdatasection': {
      const t = str(0);
      if (t == null || !top || top.content === 'text') return lost();
      content('text');
      rec.xmlOut += line() + '<![CDATA[' + t + ']]>';
      return UNDEF;
    }
    case 'записатькомментарий': case 'writecomment': {
      const t = str(0);
      if (t == null || (top && top.content === 'text')) return lost();
      content('node');
      rec.xmlOut += line() + '<!--' + t + '-->';
      return UNDEF;
    }
    case 'записатьбезобработки': case 'writeraw': {
      const t = str(0);
      if (t == null || !top || top.content) return lost();
      content('node');
      rec.xmlOut += t;
      return UNDEF;
    }
    case 'записатьконецэлемента': case 'writeendelement': {
      if (!top) return lost();
      stack.pop();
      if (top.open) rec.xmlOut += '/>';
      else if (top.content === 'text') rec.xmlOut += '</' + top.name + '>';
      else rec.xmlOut += line() + '</' + top.name + '>';
      return UNDEF;
    }
    default: return undefined;
  }
}

// Whole elements written by the platform itself (ЗаписьDOM, СериализаторXDTO): their lines,
// each indented by tabs of its own depth; null leaves the text unknown.
export function xmlWriteBlock(rec, lines) {
  if (rec.xmlOut == null) return;
  const stack = rec.xmlStack || [];
  const top = stack[stack.length - 1];
  if (!lines || (top && top.content === 'text')) { rec.xmlOut = null; return; }
  if (top && top.open) { rec.xmlOut += '>'; top.open = false; }
  if (top) top.content = 'node';
  // Without indents the elements follow one another.
  if (rec.xmlIndent === null) { rec.xmlOut += lines.map((x) => x.replace(/^\t+/, '')).join(''); return; }
  const pad = rec.xmlIndent.repeat(stack.length);
  const own = lines.map((x) => pad + x.replace(/^\t+/, (m) => rec.xmlIndent.repeat(m.length)));
  rec.xmlOut += (rec.xmlOut ? '\n' : '') + own.join('\n');
}

// A query's text outside its strings and comments: the statements (by «;») and
// the parameters (&Имя, in the order they first come). null — an empty
// statement in the middle (1C fails on it).
export function queryText(text) {
  const parts = [];
  const params = [];
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && !(text[j] === '"' && text[j + 1] !== '"')) j += text[j] === '"' ? 2 : 1;
      cur += text.slice(i, j + 1);
      i = j;
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      cur += '\n';
      continue;
    }
    if (c === '&') {
      const m = /^[\p{L}_][\p{L}\d_]*/u.exec(text.slice(i + 1));
      if (m && !params.some((p) => p.toLowerCase() === m[0].toLowerCase())) params.push(m[0]);
    }
    if (c === ';') { parts.push(cur); cur = ''; continue; }
    cur += c;
  }
  parts.push(cur);
  while (parts.length > 1 && !parts[parts.length - 1].trim()) parts.pop();
  return parts.some((p) => !p.trim()) ? null : { parts, params };
}
