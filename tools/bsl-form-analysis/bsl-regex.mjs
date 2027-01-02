// Regular expressions of the global context (СтрПодобнаПоРегулярномуВыражению,
// СтрНайтиПоРегулярномуВыражению, СтрНайтиВсеПоРегулярномуВыражению,
// СтрЗаменитьПоРегулярномуВыражению) as 1C computes them. The platform uses
// ICU; a pattern is translated into a JavaScript one (flag v) with ICU's
// meaning of \w \d \s \b . ^ $, inline flags and line terminators. What the
// translation is not sure of (atomic groups, possessive quantifiers, \h \R \X,
// blocks of \p, set operations over ranges, free spacing with a class) leaves
// the call unknown; a syntax error ICU reports is raised with 1C's text.
// Checked in 1C 8.3.27 (2026-10-06): bsl-builtins.1c.json.

// ICU line terminators: CR LF counts as one.
const RX_LT = '\\n\\v\\f\\r\\u{85}\\u{2028}\\u{2029}';
// \w of ICU: letters (Alphabetic), marks, decimal digits, connectors, ZWNJ, ZWJ.
const RX_W = '\\p{Alphabetic}\\p{M}\\p{Nd}\\p{Pc}\\u{200c}\\u{200d}';
const RX_WORD = '[' + RX_W + ']';
const RX_START = '(?<![\\s\\S])';
const RX_END = '(?![\\s\\S])';
const RX_NOT_IN_CRLF = '(?<!\\r(?=\\n))';
const RX_POSIX = {
  alpha: '\\p{Alphabetic}', upper: '\\p{Uppercase}', lower: '\\p{Lowercase}', digit: '\\p{Nd}', alnum: '[\\p{Alphabetic}\\p{Nd}]',
  space: '\\p{White_Space}', punct: '\\p{P}', xdigit: '[\\p{Nd}\\p{Hex_Digit}]', cntrl: '\\p{Cc}', word: RX_WORD, blank: '[\\p{Zs}\\t]',
};

// A syntax error of ICU as 1C reports it.
function rx_fail(code, name, pattern) {
  return { error: 'Ошибка при работе с регулярными выражениями. Код ошибки - ' + code + ' (' + name + ')\n' + pattern };
}

// A literal character in the v-flag syntax: letters and digits as they are, the rest escaped.
function rx_lit(cp) {
  return /^[\p{L}\p{N}_]$/u.test(String.fromCodePoint(cp)) ? String.fromCodePoint(cp) : '\\u{' + cp.toString(16) + '}';
}

// \p{Name}: a name JavaScript knows, or an ICU script name (\p{Cyrillic}).
function rx_property(name, negate) {
  if (/^In/.test(name)) return null;
  for (const cand of [name, 'Script=' + name]) {
    try { new RegExp('\\p{' + cand + '}', 'v'); return (negate ? '\\P{' : '\\p{') + cand + '}'; } catch { /* next */ }
  }
  return null;
}

// Translates an ICU pattern: { source, groups } | { error } | null (not sure).
export function rx_translate(pattern, multiline) {
  const cps = Array.from(pattern, (c) => c.codePointAt(0));
  const at = (i) => (i < cps.length ? String.fromCodePoint(cps[i]) : '');
  let i = 0;
  let out = '';
  let groups = 0;
  const backrefs = [];
  // Scopes: the flags (m s x), modifiers to reopen after |, a lookbehind.
  const stack = [{ m: multiline, s: false, x: false, wraps: [], behind: false, look: false }];
  const top = () => stack[stack.length - 1];
  // What precedes: 'atom' can be repeated, 'start' (nothing yet), 'fixed' (an
  // anchor, a lookaround, a quantifier) cannot.
  let last = 'start';
  let usesCase = false;

  // An escape outside a class: { text, kind } | { error } | null.
  function escape() {
    i++;
    if (i >= cps.length) return rx_fail('10303', 'U_REGEX_BAD_ESCAPE_SEQUENCE', pattern);
    const c = at(i);
    i++;
    switch (c) {
      case 'd': return { text: '\\p{Nd}', kind: 'atom' };
      case 'D': return { text: '\\P{Nd}', kind: 'atom' };
      case 'w': return { text: RX_WORD, kind: 'atom' };
      case 'W': return { text: '[^' + RX_W + ']', kind: 'atom' };
      case 's': return { text: '\\p{White_Space}', kind: 'atom' };
      case 'S': return { text: '\\P{White_Space}', kind: 'atom' };
      case 'b': return { text: '(?:(?<=' + RX_WORD + ')(?!' + RX_WORD + ')|(?<!' + RX_WORD + ')(?=' + RX_WORD + '))', kind: 'fixed' };
      case 'B': return { text: '(?:(?<=' + RX_WORD + ')(?=' + RX_WORD + ')|(?<!' + RX_WORD + ')(?!' + RX_WORD + '))', kind: 'fixed' };
      case 'A': return { text: RX_START, kind: 'fixed' };
      case 'z': return { text: RX_END, kind: 'fixed' };
      case 'Z': return { text: RX_NOT_IN_CRLF + '(?=(?:\\r\\n|[' + RX_LT + '])?' + RX_END + ')', kind: 'fixed' };
      case 'p': case 'P': {
        let name;
        if (at(i) === '{') {
          const close = cps.indexOf(0x7d, i);
          if (close < 0) return null;
          name = String.fromCodePoint(...cps.slice(i + 1, close));
          i = close + 1;
        } else { name = at(i); i++; }
        const text = rx_property(name, c === 'P');
        return text ? { text, kind: 'atom' } : null;
      }
      case 'Q': {
        let end = i;
        while (end < cps.length && !(cps[end] === 0x5c && cps[end + 1] === 0x45)) end++;
        const text = cps.slice(i, end).map(rx_lit).join('');
        i = Math.min(end + 2, cps.length);
        return { text: text ? '(?:' + text + ')' : '', kind: text ? 'atom' : 'none' };
      }
      default: {
        const code = rx_code(c);
        if (code === undefined) return null;
        if (code !== null) return { text: rx_lit(code), kind: 'atom' };
        if (/[1-9]/.test(c)) {
          if (/[0-9]/.test(at(i))) return null;
          const n = Number(c);
          if (top().behind) return null;
          backrefs.push({ n, before: groups });
          return { text: '\\' + n, kind: 'atom' };
        }
        if (/[\p{L}\p{N}]/u.test(c)) return null;
        return { text: rx_lit(c.codePointAt(0)), kind: 'atom' };
      }
    }
  }

  // A code of an escape (\t \n \x41 \x{41} A \0101): a number, null — not
  // a character escape, undefined — not supported.
  function rx_code(c) {
    switch (c) {
      case 't': return 9;
      case 'n': return 10;
      case 'r': return 13;
      case 'f': return 12;
      case 'a': return 7;
      case 'e': return 27;
      case 'x': {
        if (at(i) === '{') {
          const close = cps.indexOf(0x7d, i);
          const hex = close < 0 ? '' : String.fromCodePoint(...cps.slice(i + 1, close));
          if (!/^[0-9a-f]{1,6}$/i.test(hex)) return undefined;
          i = close + 1;
          return parseInt(hex, 16);
        }
        const hex = at(i) + at(i + 1);
        if (!/^[0-9a-f]{2}$/i.test(hex)) return undefined;
        i += 2;
        return parseInt(hex, 16);
      }
      case 'u': case 'U': {
        const len = c === 'u' ? 4 : 8;
        const hex = cps.slice(i, i + len).map((x) => String.fromCodePoint(x)).join('');
        if (!new RegExp('^[0-9a-f]{' + len + '}$', 'i').test(hex)) return undefined;
        i += len;
        const v = parseInt(hex, 16);
        return v <= 0x10ffff ? v : undefined;
      }
      case '0': {
        let oct = '';
        while (oct.length < 3 && /[0-7]/.test(at(i))) { oct += at(i); i++; }
        return parseInt(oct || '0', 8);
      }
      case 'G': case 'X': case 'R': case 'h': case 'H': case 'v': case 'V': case 'N': case 'k': case 'K': case 'c': case 'E':
        return undefined;
      default: return null;
    }
  }

  // A class [...]: its v-flag text | { error } | null.
  function klass() {
    i++;
    let text = '[';
    if (at(i) === '^') { text += '^'; i++; }
    const items = [];
    let ops = false;
    let first = true;
    while (true) {
      if (i >= cps.length) return rx_fail('1030f', 'U_REGEX_MISSING_CLOSE_BRACKET', pattern);
      const c = at(i);
      if (c === ']' && !first) { i++; break; }
      first = false;
      if ((c === '&' && at(i + 1) === '&') || (c === '-' && at(i + 1) === '-')) {
        if (!items.length) return null;
        items.push({ op: c + c });
        ops = true;
        i += 2;
        continue;
      }
      if (c === '[') {
        if (at(i + 1) === ':') {
          const set = posix();
          if (!set) return null;
          items.push({ set });
          continue;
        }
        const nested = klass();
        if (nested === null || typeof nested === 'object') return nested;
        items.push({ set: nested });
        continue;
      }
      let cp;
      if (c === '\\') {
        i++;
        if (i >= cps.length) return rx_fail('10303', 'U_REGEX_BAD_ESCAPE_SEQUENCE', pattern);
        const e = at(i);
        i++;
        const sets = { d: '\\p{Nd}', D: '\\P{Nd}', w: RX_WORD, W: '[^' + RX_W + ']', s: '\\p{White_Space}', S: '\\P{White_Space}' };
        if (sets[e]) { items.push({ set: sets[e] }); continue; }
        if (e === 'p' || e === 'P') {
          let name;
          if (at(i) === '{') {
            const close = cps.indexOf(0x7d, i);
            if (close < 0) return null;
            name = String.fromCodePoint(...cps.slice(i + 1, close));
            i = close + 1;
          } else { name = at(i); i++; }
          const p = rx_property(name, e === 'P');
          if (!p) return null;
          items.push({ set: p });
          continue;
        }
        const code = rx_code(e);
        if (code === undefined || e === 'b' || e === 'Q') return null;
        if (code !== null) cp = code;
        else if (/[\p{L}\p{N}]/u.test(e)) return null;
        else cp = e.codePointAt(0);
      } else {
        cp = cps[i];
        i++;
      }
      // A range a-b; «-» first or last is itself.
      const prev = items[items.length - 1];
      if (prev && prev.dash) {
        items.pop();
        const from = items.pop();
        if (!from || from.cp === undefined || from.range) return null;
        if (cp < from.cp) return null;
        items.push({ cp: from.cp, to: cp, range: true });
        continue;
      }
      if (cp === 0x2d && c === '-' && items.length && at(i) !== ']' && !items[items.length - 1].op) {
        if (items[items.length - 1].set !== undefined || items[items.length - 1].range) return null;
        items.push({ dash: true });
        continue;
      }
      items.push({ cp });
    }
    if (items.some((it) => it.dash)) return null;
    const one = (it) => (it.set !== undefined ? it.set : it.range ? rx_lit(it.cp) + '-' + rx_lit(it.to) : rx_lit(it.cp));
    if (ops) {
      // Set operations: operands of one item each, not ranges.
      for (let k = 0; k < items.length; k++) {
        const isOp = k % 2 === 1;
        if (isOp !== !!items[k].op || (!isOp && items[k].range)) return null;
      }
      if (items.length % 2 === 0) return null;
      // Operands that are sets of several letters need their own brackets.
      return text + items.map((it) => (it.op ? it.op : it.set !== undefined && !/^(\[|\\[pP]\{)/.test(it.set) ? '[' + it.set + ']' : one(it))).join('') + ']';
    }
    return text + items.map(one).join('') + ']';
  }

  // [:name:] or [:^name:] at i: its set, or null.
  function posix() {
    let close = -1;
    for (let k = i + 2; k + 1 < cps.length; k++) if (cps[k] === 0x3a && cps[k + 1] === 0x5d) { close = k; break; }
    if (close < 0) return null;
    const inner = String.fromCodePoint(...cps.slice(i + 2, close));
    const neg = inner.startsWith('^');
    const set = RX_POSIX[neg ? inner.slice(1) : inner];
    if (!set) return null;
    i = close + 2;
    return neg ? '[^' + set + ']' : set;
  }

  function closeWraps() { return ')'.repeat(top().wraps.length); }

  while (i < cps.length) {
    const c = at(i);
    const scope = top();
    if (scope.x) {
      if (/\p{White_Space}/u.test(c)) { i++; continue; }
      if (c === '#') {
        while (i < cps.length && !/[\n\v\f\r\u0085\u2028\u2029]/.test(at(i))) i++;
        continue;
      }
    }
    if (c === '\\') {
      const e = escape();
      if (!e || e.error) return e;
      out += e.text;
      if (e.kind !== 'none') last = e.kind;
      continue;
    }
    if (c === '[') {
      if (scope.x) return null;
      // [:alpha:] alone is a set too.
      if (at(i + 1) === ':') {
        const set = posix();
        if (!set) return null;
        out += set;
        last = 'atom';
        continue;
      }
      const k = klass();
      if (k === null || typeof k === 'object') return k;
      out += k;
      last = 'atom';
      continue;
    }
    if (c === '(') {
      if (at(i + 1) !== '?') {
        groups++;
        stack.push({ ...scope, wraps: [], look: false });
        out += '(';
        i++;
        last = 'start';
        continue;
      }
      const d = at(i + 2);
      if (d === '#') {
        const close = cps.indexOf(0x29, i);
        if (close < 0) return rx_fail('10306', 'U_REGEX_MISMATCHED_PAREN', pattern);
        i = close + 1;
        continue;
      }
      if (d === ':' || d === '=' || d === '!') {
        stack.push({ ...scope, wraps: [], look: d !== ':' });
        out += '(?' + d;
        i += 3;
        last = 'start';
        continue;
      }
      if (d === '<' && (at(i + 3) === '=' || at(i + 3) === '!')) {
        stack.push({ ...scope, wraps: [], look: true, behind: true });
        out += '(?<' + at(i + 3);
        i += 4;
        last = 'start';
        continue;
      }
      if (d === '<') return rx_fail('10301', 'U_REGEX_RULE_SYNTAX', pattern);
      // Flags: (?i) (?-i) (?s) (?m) (?x), scoped (?i:...).
      let j = i + 2;
      let on = true;
      const set = {};
      while (j < cps.length && /[ismx-]/.test(at(j))) {
        if (at(j) === '-') { if (!on) return null; on = false; } else set[at(j)] = on;
        j++;
      }
      if (at(j) !== ':' && at(j) !== ')') return null;
      const flags = { ...scope, wraps: [], look: false };
      for (const f of 'msx') if (f in set) flags[f] = set[f];
      const mod = 'i' in set ? (set.i ? '(?i:' : '(?-i:') : '';
      if (mod) usesCase = true;
      if (at(j) === ':') {
        stack.push(flags);
        out += mod || '(?:';
        i = j + 1;
        last = 'start';
        continue;
      }
      // A bare (?i): the rest of the group, its later alternatives too.
      scope.m = flags.m; scope.s = flags.s; scope.x = flags.x;
      if (mod) { scope.wraps.push(mod); out += mod; }
      i = j + 1;
      continue;
    }
    if (c === ')') {
      if (stack.length === 1) return rx_fail('10306', 'U_REGEX_MISMATCHED_PAREN', pattern);
      out += closeWraps() + ')';
      const closed = stack.pop();
      i++;
      last = closed.look ? 'fixed' : 'atom';
      continue;
    }
    if (c === '|') {
      out += closeWraps() + '|' + scope.wraps.join('');
      i++;
      last = 'start';
      continue;
    }
    if (c === '*' || c === '+' || c === '?' || c === '{') {
      let q = c;
      let unbounded = c === '*' || c === '+';
      if (c === '{') {
        const rest = String.fromCodePoint(...cps.slice(i));
        const m = /^\{(\d+)(,(\d*))?\}/.exec(rest);
        // A brace after an atom that is no interval ({,2} {Lu} {x): ICU fails.
        if (!m) return last === 'atom' ? rx_fail('10308', 'U_REGEX_BAD_INTERVAL', pattern) : null;
        if (m[3] !== undefined && m[3] !== '' && Number(m[3]) < Number(m[1])) return rx_fail('10309', 'U_REGEX_MAX_LT_MIN', pattern);
        unbounded = m[2] !== undefined && m[3] === '';
        q = m[0];
      }
      if (last === 'start' && c !== '{') return rx_fail('10301', 'U_REGEX_RULE_SYNTAX', pattern);
      if (last !== 'atom') return null;
      if (unbounded && stack.some((s) => s.behind)) return rx_fail('1030c', 'U_REGEX_LOOK_BEHIND_LIMIT', pattern);
      i += Array.from(q).length;
      if (at(i) === '+') return null;
      if (at(i) === '?') { q += '?'; i++; }
      out += q;
      last = 'fixed';
      continue;
    }
    if (c === '}') return rx_fail('10301', 'U_REGEX_RULE_SYNTAX', pattern);
    if (c === '.') { out += scope.s ? '[\\s\\S]' : '[^' + RX_LT + ']'; i++; last = 'atom'; continue; }
    if (c === '^') {
      out += scope.m ? '(?:' + RX_START + '|(?<=[' + RX_LT + '])' + RX_NOT_IN_CRLF + '(?=[\\s\\S]))' : RX_START;
      i++;
      last = 'fixed';
      continue;
    }
    if (c === '$') {
      out += scope.m ? '(?:(?=[' + RX_LT + '])' + RX_NOT_IN_CRLF + '|' + RX_END + ')' : RX_NOT_IN_CRLF + '(?=(?:\\r\\n|[' + RX_LT + '])?' + RX_END + ')';
      i++;
      last = 'fixed';
      continue;
    }
    out += rx_lit(cps[i]);
    i++;
    last = 'atom';
  }
  if (stack.length > 1) return rx_fail('10306', 'U_REGEX_MISMATCHED_PAREN', pattern);
  for (const b of backrefs) {
    if (b.n > groups) return rx_fail('1030a', 'U_REGEX_INVALID_BACK_REF', pattern);
    if (b.n > b.before) return null;
  }
  return { source: out + closeWraps(), groups, usesCase };
}

// Characters whose full case folding is not one character (ß — SS): ICU folds
// them fully, JavaScript simply; a comparison without case is not sure then.
function rx_fullFolding(s) {
  for (const ch of s) if (ch.toUpperCase().length !== ch.length || ch.toLowerCase().length !== ch.length) return true;
  return false;
}

// (?i) over the whole pattern as the flag i: an engine older than Node 23 has no (?i:…) of its own.
// null — a part of the pattern keeps its case: not said then.
export function rx_wholeCaseless(source) {
  let out = '', i = 0;
  for (;;) {
    if (!source.startsWith('(?i:', i)) return null;
    let depth = 1, j = i + 4;
    for (; j < source.length && depth; j++) {
      if (source[j] === '\\') j++;
      else if (source[j] === '(') { if (/^\(\?-?i:/.test(source.slice(j, j + 5))) return null; depth++; } else if (source[j] === ')') depth--;
    }
    if (depth) return null;
    out += '(?:' + source.slice(i + 4, j);
    if (j === source.length) return out;
    if (source[j] !== '|') return null;
    out += '|';
    i = j + 1;
  }
}

const RX_CACHE = new Map();

// The compiled pattern: { find (global), at (sticky), groups } | { error } | null.
export function rx_compile(pattern, ignoreCase, multiline) {
  const key = (ignoreCase ? 'i' : '-') + (multiline ? 'm' : '-') + pattern;
  if (RX_CACHE.has(key)) return RX_CACHE.get(key);
  const t = rx_translate(pattern, multiline);
  let r = t;
  if (t && !t.error) {
    const make = (source, f) => ({ find: new RegExp(source, 'g' + f), at: new RegExp(source, 'y' + f), whole: new RegExp('(?:' + source + ')' + RX_END, 'y' + f), groups: t.groups, caseless: ignoreCase || t.usesCase });
    try { r = make(t.source, 'dv' + (ignoreCase ? 'i' : '')); } catch {
      const whole = t.usesCase ? rx_wholeCaseless(t.source) : null;
      try { r = whole === null ? null : make(whole, 'dvi'); } catch { r = null; }
    }
  }
  if (RX_CACHE.size > 500) RX_CACHE.clear();
  RX_CACHE.set(key, r);
  return r;
}

// The next index after an empty match: a whole code point.
function rx_step(s, i) {
  const c = s.charCodeAt(i);
  return c >= 0xd800 && c <= 0xdbff && i + 1 < s.length ? i + 2 : i + 1;
}

// Matches from an index, as ICU's find() goes on after each.
function* rx_all(re, s, from) {
  let pos = from;
  while (pos <= s.length) {
    re.lastIndex = pos;
    const m = re.exec(s);
    if (!m) return;
    yield m;
    pos = m[0] === '' ? rx_step(s, m.index) : m.index + m[0].length;
  }
}

// The replacement of ICU: $n a group (as many digits as the number of groups
// has), \c the character c, $ before a non-digit itself; null — a group the
// pattern has not (1C then returns a broken string).
function rx_replacement(text, groups) {
  const parts = [];
  const digits = String(groups).length;
  let lit = '';
  for (let k = 0; k < text.length; k++) {
    const c = text[k];
    if (c === '\\') {
      if (k + 1 >= text.length) return null;
      k++;
      lit += text[k];
      continue;
    }
    if (c === '$' && /[0-9]/.test(text[k + 1] || '')) {
      let n = 0;
      let used = 0;
      while (used < digits && /[0-9]/.test(text[k + 1] || '')) { n = n * 10 + Number(text[k + 1]); k++; used++; }
      if (n > groups) return null;
      parts.push(lit, n);
      lit = '';
      continue;
    }
    lit += c;
  }
  parts.push(lit);
  return parts;
}

export const REGEX_FUNCTIONS = (() => {
  const S = (v) => ({ k: 'str', v: String(v) });
  const N = (v) => ({ k: 'num', v });
  const B = (v) => ({ k: 'bool', v: !!v });
  const MISMATCH = (n) => ({ k: 'error', text: "Несоответствие типов (параметр номер '" + n + "')" });
  const BAD = (n) => ({ k: 'error', text: "Недопустимое значение параметра (параметр номер '" + n + "')" });
  // A value known not to be of the type: its kind is one the analysis is sure of.
  const SURE = new Set(['str', 'num', 'bool', 'date', 'undef', 'null', 'array', 'struct', 'type']);
  // An argument: { v } of its value, { def } when left out, { error } or null (unknown).
  function arg(a, i, kind) {
    const x = a[i];
    if (!x || x.omitted) return { def: true };
    if (x.k === kind) return { v: x.v };
    return SURE.has(x.k) ? { error: MISMATCH(i + 1) } : null;
  }
  const result = (type, start, value) => {
    const props = new Map();
    for (const [ru, en, v] of [['начальнаяпозиция', 'startindex', N(start)], ['длина', 'length', N(value.length)], ['значение', 'value', S(value)]]) { props.set(ru, v); props.set(en, v); }
    return { k: 'rec', type, text: type, shown: type, exactType: true, props, calls: [], items: [], itemConds: [] };
  };
  // A match as РезультатПоискаПоРегулярномуВыражению with its groups.
  function found(m, groups) {
    const r = m ? result('РезультатПоискаПоРегулярномуВыражению', m.index + 1, m[0]) : result('РезультатПоискаПоРегулярномуВыражению', 0, '');
    r.regexGroups = [];
    if (m) {
      for (let g = 1; g <= groups; g++) {
        r.regexGroups.push(m[g] === undefined ? result('ГруппаРезультатаПоискаПоРегулярномуВыражению', 0, '')
          : result('ГруппаРезультатаПоискаПоРегулярномуВыражению', m.indices[g][0] + 1, m[g]));
      }
    }
    return r;
  }
  // The string, the pattern and flags given as Булево at the indexes: { s, re } | an error | null.
  function prepare(a, boolAt) {
    const s = arg(a, 0, 'str');
    if (!s || s.error) return s && s.error;
    if (s.def) return null;
    const p = arg(a, 1, 'str');
    if (!p || p.error) return p && p.error;
    if (p.def) return null;
    const flags = [];
    for (const k of boolAt) {
      const f = arg(a, k, 'bool');
      if (!f || f.error) return f && f.error;
      flags.push(!!f.v);
    }
    return { s: s.v, p: p.v, flags };
  }
  // Compiles; null when the result is not sure.
  function compile(x, ignoreCase, multiline) {
    const re = rx_compile(x.p, ignoreCase, multiline);
    if (!re) return null;
    if (re.error) return { k: 'error', text: re.error };
    if (re.caseless && (rx_fullFolding(x.s) || rx_fullFolding(x.p))) return null;
    return re;
  }
  const fns = {};
  const def = (names, fn) => { for (const n of names.split(' ')) fns[n] = fn; };

  def('стрподобнапорегулярномувыражению strmatchregularexpression', (a) => {
    const x = prepare(a, [2, 3]);
    if (!x || x.k === 'error') return x;
    const re = compile(x, x.flags[0], x.flags[1]);
    if (!re || re.k === 'error') return re;
    re.whole.lastIndex = 0;
    return B(re.whole.test(x.s));
  });

  def('стрзаменитьпорегулярномувыражению strreplaceregularexpression', (a) => {
    const x = prepare(a, [3, 4]);
    if (!x || x.k === 'error') return x;
    const r = arg(a, 2, 'str');
    if (!r || r.error) return r && r.error;
    if (r.def) return null;
    const re = compile(x, x.flags[0], x.flags[1]);
    if (!re || re.k === 'error') return re;
    const parts = rx_replacement(r.v, re.groups);
    if (!parts) return null;
    let out = '';
    let pos = 0;
    for (const m of rx_all(re.find, x.s, 0)) {
      out += x.s.slice(pos, m.index);
      for (const p of parts) out += typeof p === 'number' ? (m[p] ?? '') : p;
      pos = m.index + m[0].length;
    }
    return S(out + x.s.slice(pos));
  });

  def('стрнайтивсепорегулярномувыражению strfindallregularexpression', (a) => {
    const x = prepare(a, [2, 3]);
    if (!x || x.k === 'error') return x;
    const re = compile(x, x.flags[0], x.flags[1]);
    if (!re || re.k === 'error') return re;
    // An empty string or pattern: nothing found (checked in 1C).
    const items = x.s === '' || x.p === '' ? [] : Array.from(rx_all(re.find, x.s, 0), (m) => found(m, re.groups));
    return { k: 'array', items, conds: items.map(() => null) };
  });

  // СтрНайтиПоРегулярномуВыражению(Строка, РегулярноеВыражение, НаправлениеПоиска,
  // НачальнаяПозиция, НомерВхождения, ИгнорироватьРегистр, МногострочныйПоиск).
  def('стрнайтипорегулярномувыражению strfindregularexpression', (a) => {
    // A place and a number of the match given as Булево are 1 and 0.
    a = a.map((x, i) => ((i === 3 || i === 4) && x && x.k === 'bool' ? { k: 'num', v: x.v ? 1 : 0 } : x));
    // The parameters are checked in their order: the flags (6, 7) after the others.
    const x = prepare(a, []);
    if (!x || x.k === 'error') return x;
    let back = false;
    const dir = a[2];
    if (dir && !dir.omitted) {
      if (dir.k === 'enum' && /\.(СКонца|FromEnd)$/i.test(dir.text)) back = true;
      else if (!(dir.k === 'enum' && /\.(СНачала|FromBegin)$/i.test(dir.text))) return SURE.has(dir.k) ? MISMATCH(3) : null;
    }
    const st = arg(a, 3, 'num');
    if (!st || st.error) return st && st.error;
    const no = arg(a, 4, 'num');
    if (!no || no.error) return no && no.error;
    for (const k of [5, 6]) {
      const f = arg(a, k, 'bool');
      if (!f || f.error) return f && f.error;
      x.flags.push(!!f.v);
    }
    const len = x.s.length;
    let start = st.def ? (back ? len : 1) : Math.trunc(st.v);
    if (!st.def && (start < 1 || start > len)) return BAD(4);
    const count = no.def ? 1 : Math.trunc(no.v);
    if (count < 1) return BAD(5);
    const re = compile(x, x.flags[0], x.flags[1]);
    if (!re || re.k === 'error') return re;
    if (x.s === '' || x.p === '') return found(null, re.groups);
    let n = 0;
    if (!back) {
      for (const m of rx_all(re.find, x.s, start - 1)) if (++n === count) return found(m, re.groups);
      return found(null, re.groups);
    }
    // From the end: a match starting at each position back from the start one.
    let p = start - 1;
    while (p >= 0) {
      re.at.lastIndex = p;
      const m = re.at.exec(x.s);
      if (m && ++n === count) return found(m, re.groups);
      const step = m ? Math.max(m[0].length, 1) : 1;
      p -= step;
      if (p > 0 && x.s.charCodeAt(p) >= 0xdc00 && x.s.charCodeAt(p) <= 0xdfff) p--;
    }
    return found(null, re.groups);
  });
  return fns;
})();
