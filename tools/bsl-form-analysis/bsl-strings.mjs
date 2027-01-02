// Pure string operations shared by analysis and compiled execution. Coercion,
// unknown values, errors and probe questions remain owned by FormAnalyzer.
export function bslStringCase(text, upper) {
  const all = upper ? text.toUpperCase() : text.toLowerCase();
  if (all.length === text.length) return all;
  // 1C keeps a character whose case mapping expands (ß, İ) unchanged.
  return [...text].map(c => { const x = upper ? c.toUpperCase() : c.toLowerCase(); return x.length === c.length ? x : c; }).join('');
}

export const BSL_STRING_OPS = Object.freeze({
  // Literal, left to right, without overlaps; an empty search goes between the characters.
  replace: (text, search, replacement) => {
    if (!search) return text.split(search).join(replacement);
    let at = text.indexOf(search);
    if (at < 0) return text;
    let out = '', from = 0;
    for (; at >= 0; at = text.indexOf(search, from)) { out += text.slice(from, at) + replacement; from = at + search.length; }
    return out + text.slice(from);
  },
  blank: text => text.trim() === '',
  trim: text => text.trim(),
  trimLeft: text => text.replace(/^\s+/, ''),
  trimRight: text => text.replace(/\s+$/, ''),
  upper: text => bslStringCase(text, true),
  lower: text => bslStringCase(text, false),
  length: text => text.length,
  left: (text, count) => text.slice(0, Math.max(0, count)),
  right: (text, count) => count > 0 ? text.slice(-count) : '',
  mid: (text, start, count) => count === undefined || count < 0 ? text.slice(Math.max(1, start) - 1) : text.substr(Math.max(1, start) - 1, Math.max(0, count)),
  starts: (text, prefix) => text.startsWith(prefix),
  ends: (text, suffix) => text.endsWith(suffix),
});

// Only delimiter regexes are cached, never values or results. Bound the cache
// for modules constructing an unbounded sequence of distinct delimiters.
const BSL_STRING_DELIMITERS = new Map();
export function bslStringSplit(text, delimiters, includeEmpty = true) {
  // One delimiter (a code unit, as the class below matches): the string's own split.
  if (delimiters.length === 1) { const parts = text.split(delimiters); return includeEmpty ? parts : parts.filter(x => x !== ''); }
  let re = BSL_STRING_DELIMITERS.get(delimiters);
  if (!re) {
    re = new RegExp('[' + delimiters.replace(/[\\\]^-]/g, '\\$&') + ']');
    if (BSL_STRING_DELIMITERS.size >= 128) BSL_STRING_DELIMITERS.delete(BSL_STRING_DELIMITERS.keys().next().value);
    BSL_STRING_DELIMITERS.set(delimiters, re);
  }
  const parts = text.split(re);
  return includeEmpty ? parts : parts.filter(x => x !== '');
}

// A distinct refusal marker: undefined is a legitimate BSL argument/value.
export const BSL_STRING_MISS = Object.freeze({ stringRuntimeMiss: true });
const bslStringUnary = op => args => typeof args[0] === 'string' ? op(args[0]) : BSL_STRING_MISS;
const bslStringBinary = op => args => typeof args[0] === 'string' && typeof args[1] === 'string' ? op(args[0], args[1]) : BSL_STRING_MISS;
const bslStringCount = op => args => typeof args[0] === 'string' && typeof args[1] === 'number' ? op(args[0], args[1]) : BSL_STRING_MISS;
// Functions of one string: the compiled code calls them without an argument array.
const BSL_STRING_UNARY_ENTRIES = [
  ['стрдлина strlen', BSL_STRING_OPS.length],
  ['врег upper', BSL_STRING_OPS.upper],
  ['нрег lower', BSL_STRING_OPS.lower],
  ['сокрлп trimall', BSL_STRING_OPS.trim],
  ['сокрл triml', BSL_STRING_OPS.trimLeft],
  ['сокрп trimr', BSL_STRING_OPS.trimRight],
  ['пустаястрока isblankstring', BSL_STRING_OPS.blank],
];
export const BSL_STRING_UNARY = new Map(BSL_STRING_UNARY_ENTRIES.flatMap(([names, op]) => names.split(' ').map(name => [name, op])));
const BSL_STRING_ENTRIES = [
  ...BSL_STRING_UNARY_ENTRIES.map(([names, op]) => [names, bslStringUnary(op)]),
  ['стрначинаетсяс strstartswith', args => (args[1] === '' ? BSL_STRING_MISS : bslStringBinary(BSL_STRING_OPS.starts)(args))],
  ['стрзаканчиваетсяна strendswith', args => (args[1] === '' ? BSL_STRING_MISS : bslStringBinary(BSL_STRING_OPS.ends)(args))],
  ['лев left', bslStringCount(BSL_STRING_OPS.left)],
  ['прав right', bslStringCount(BSL_STRING_OPS.right)],
  ['сред mid', args => typeof args[0] === 'string' && typeof args[1] === 'number' && (args.length < 3 || typeof args[2] === 'number') ? BSL_STRING_OPS.mid(args[0], args[1], args[2]) : BSL_STRING_MISS],
  ['стрзаменить strreplace', args => typeof args[0] === 'string' && typeof args[1] === 'string' && typeof args[2] === 'string' ? BSL_STRING_OPS.replace(args[0], args[1], args[2]) : BSL_STRING_MISS],
  ['стрразделить strsplit', args => {
    if (typeof args[0] !== 'string' || typeof args[1] !== 'string' || !(args[2] === undefined || typeof args[2] === 'boolean')) return BSL_STRING_MISS;
    const parts = bslStringSplit(args[0], args[1], args[2] !== false);
    const items = new Array(parts.length), conds = new Array(parts.length);
    for (let i = 0; i < parts.length; i++) { items[i] = { k: 'str', v: parts[i] }; conds[i] = null; }
    return { k: 'array', items, conds };
  }],
  ['стрсоединить strconcat', args => {
    const a = args[0];
    if (!a || a.k !== 'array' || !a.items.every(x => x.k === 'str') || !(args[1] === undefined || typeof args[1] === 'string')) return BSL_STRING_MISS;
    return a.items.map(x => x.v).join(args[1] || '');
  }],
];
export const BSL_STRING_FAST = new Map(BSL_STRING_ENTRIES.flatMap(([names, call]) => names.split(' ').map(name => [name, call])));
