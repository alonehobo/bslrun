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
      if (n < 0) return { k: 'error', text: "Недопустимое значение параметра (параметр номер '1')" };
      const sp = objSpans(t)[n - 1];
      return n >= 1 && sp ? set(t.slice(0, sp[0]) + s + '\n' + t.slice(sp[2])) : UNDEF;
    }
    case 'удалитьстроку': case 'deleteline': {
      const n = int(0);
      if (n == null) return set(null);
      // Line 0 takes all the text away, as in 1C.
      if (n === 0) return set('');
      const sp = objSpans(t)[n - 1];
      return n >= 1 && sp ? set(t.slice(0, sp[0]) + t.slice(sp[2])) : UNDEF;
    }
    case 'получитьобласть': case 'getarea': {
      const name = str(0);
      if (!args.length) return null;
      if (name == null) return null;
      if (!name.trim()) return UNDEF;
      const part = textArea(t, name);
      return part === null ? { k: 'error', text: "Недопустимое значение параметра (параметр номер '1') (Область с указанным именем не найдена)" } : { k: 'area', text: part };
    }
    case 'вывести': case 'put': {
      const src = args[0];
      if (!src || src.k !== 'rec') return null;
      const own = src.docText !== undefined ? src.docText : src.templateText;
      if (own == null) return set(null);
      if (!src.textArea) return objSpans(own).length > 1 && src !== rec ? set(null) : UNDEF;
      const out = textRendered(own, src.textParams);
      return out == null ? set(null) : out === '' ? UNDEF : set((t && !/[\r\n]$/.test(t) ? t + '\n' : t) + out);
    }
    default: return undefined;
  }
}

// Макет of a text: the lines of an area with its marks; null — no such area.
function textArea(t, name) {
  const spans = objSpans(t), line = (sp) => t.slice(sp[0], sp[1]);
  const mark = (s) => /^#Область\s+([\p{L}\p{N}_]+)\s*$/iu.exec(s);
  const from = spans.findIndex((sp) => { const m = mark(line(sp)); return m && m[1].toLowerCase() === name.trim().toLowerCase(); });
  if (from < 0) return null;
  const end = spans.findIndex((sp, i) => i > from && /^#КонецОбласти\s*$/i.test(line(sp)));
  // An area in an area, or one without an end, is not followed.
  return end < 0 || spans.slice(from + 1, end).some((sp) => /^\s*#/.test(line(sp))) ? undefined : t.slice(spans[from][0], spans[end][2]);
}
/** The names of the parameters of a text макет, [Имя] in its lines. */
export const textParameters = (t) => [...new Map([...t.matchAll(/\[([\p{L}_][\p{L}\p{N}_]*)\s*\]/gu)].map((m) => [m[1].toLowerCase(), m[1]])).values()];
// The lines of an area with its parameters in: each takes the width of its brackets — a number to
// the right, the rest to the left, «<» before it puts it to the left; what does not fit is cut, by a word if one fits.
function textRendered(t, params) {
  const lines = t.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').slice(1, -1);
  if (lines.some((s) => s.startsWith('#') || /[>^~]\[/.test(s))) return null;
  let bad = false;
  const out = lines.map((s) => s.replace(/(<?)\[([\p{L}_][\p{L}\p{N}_]*)\s*\]/gu, (all, left, name) => {
    const width = all.length - left.length, p = params && params.get(name.toLowerCase());
    if (p && p.text == null) { bad = true; return ''; }
    let text = p ? p.text : '';
    if (/\n/.test(text)) bad = true;
    if (text.length > width) {
      let cut = -1;
      for (let i = 0; i <= width; i++) if (/[ \u00a0]/.test(text[i])) cut = i;
      text = cut > 0 ? text.slice(0, cut) : text.slice(0, width);
    }
    return (left ? ' ' : '') + (p && p.num && !left ? text.padStart(width) : text.padEnd(width));
  }) + '\n').join('');
  return bad ? null : out;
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
