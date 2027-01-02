// Binary data of the global context: БуферДвоичныхДанных, Base64 and Hex
// forms of buffers and of ДвоичныеДанные, text encodings, joining and
// splitting, as 1C 8.3.27 computes them (bsl-builtins.1c.json). Values are
// records with their bytes (a Uint8Array); a buffer is { buffer: true }, its
// methods are bufferMethod. What the analysis cannot reproduce (a multi-byte
// encoding of the Far East, broken UTF-8) leaves the call unknown.

// ДвоичныеДанные: Строка() gives the bytes in Hex by spaces («61 62»).
export function binData(bytes) {
  return { k: 'rec', type: 'ДвоичныеДанные', text: 'ДвоичныеДанные', exactType: true, props: new Map(), calls: [], items: [], itemConds: [], bytes,
    get shown() { return Array.from(this.bytes, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' '); } };
}

export function binBuffer(bytes, bigEndian) {
  return { k: 'rec', type: 'БуферДвоичныхДанных', text: 'БуферДвоичныхДанных', shown: 'БуферДвоичныхДанных', exactType: true, props: new Map(), calls: [], items: [], itemConds: [],
    bytes, buffer: true, bigEndian: !!bigEndian };
}

const BIN_B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

// Base64 of bytes; lines of 64 characters with CR LF, as the platform writes them.
// An archive made here (bsl-files.mjs, zipMake: the date 1980-01-01, no time): 1C packs it another way, so its
// bytes and size are not known.
export const binOwnZip = (b) => b.length > 14 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4 && !b[10] && !b[11] && b[12] === 0x21 && !b[13];
export function binBase64(bytes, lines) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
    out += BIN_B64[(n >> 18) & 63] + BIN_B64[(n >> 12) & 63] + (i + 1 < bytes.length ? BIN_B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? BIN_B64[n & 63] : '=');
  }
  return lines ? out.replace(/(.{64})(?=.)/g, '$1\r\n') : out;
}

// Bytes of a Base64 text as the platform reads it: line breaks are skipped;
// another character outside the alphabet ends the data — between groups the
// groups before it are the result, inside a group the text is broken; a group
// with = is the last, data after it ends the result before it.
// { bytes } | { broken: true } | null (a case not checked in 1C).
export function binFromBase64(text) {
  const out = [];
  let group = [];
  let pad = 0;
  let padded = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\r' || c === '\n') continue;
    if (padded) return { bytes: Uint8Array.from(out) };
    if (c === '=') {
      if (group.length < 2) return null;
      pad++;
      group.push(0);
    } else {
      const v = BIN_B64.indexOf(c);
      if (v < 0) return group.length ? { broken: true } : { bytes: Uint8Array.from(out) };
      if (pad) return null;
      group.push(v);
    }
    if (group.length === 4) {
      const n = (group[0] << 18) | (group[1] << 12) | (group[2] << 6) | group[3];
      const bytes = [(n >> 16) & 255, (n >> 8) & 255, n & 255].slice(0, 3 - pad);
      if (pad) padded = bytes; else out.push(...bytes);
      group = [];
    }
  }
  if (group.length) return { broken: true };
  if (padded) out.push(...padded);
  return { bytes: Uint8Array.from(out) };
}

export function binHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
}

// Hex digits of a text, other characters skipped.
const binNibbles = (text) => text.replace(/[^0-9a-f]/gi, '');
const binPairs = (digits) => Uint8Array.from(digits.match(/../g) || [], (h) => parseInt(h, 16));

const BIN_ASCII = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const BIN_TEXT = (bytes) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');

// Single-byte encodings by the name 1C takes (case does not matter): the label
// of TextDecoder, or a table of its own (latin-1, ASCII).
const BIN_SINGLE = {
  'windows-1251': 'windows-1251', cp1251: 'windows-1251', cp866: 'ibm866', ibm866: 'ibm866', 'koi8-r': 'koi8-r', 'koi8-u': 'koi8-u',
  'windows-1250': 'windows-1250', 'windows-1252': 'windows-1252', 'windows-1253': 'windows-1253', 'windows-1254': 'windows-1254',
  'windows-1255': 'windows-1255', 'windows-1256': 'windows-1256', 'windows-1257': 'windows-1257', 'windows-1258': 'windows-1258',
  'windows-874': 'windows-874', 'iso-8859-2': 'iso-8859-2', 'iso-8859-3': 'iso-8859-3', 'iso-8859-4': 'iso-8859-4', 'iso-8859-5': 'iso-8859-5',
  'iso-8859-6': 'iso-8859-6', 'iso-8859-7': 'iso-8859-7', 'iso-8859-8': 'iso-8859-8', 'iso-8859-13': 'iso-8859-13', 'iso-8859-15': 'iso-8859-15',
  macintosh: 'macintosh', 'x-mac-cyrillic': 'x-mac-cyrillic', 'iso-8859-1': 'latin1', 'us-ascii': 'ascii', ascii: 'ascii',
};
const BIN_TABLES = new Map();
function binTable(label) {
  if (!BIN_TABLES.has(label)) {
    let table = null;
    if (label === 'latin1') table = Array.from({ length: 256 }, (_, i) => String.fromCharCode(i));
    else if (label === 'ascii') table = Array.from({ length: 256 }, (_, i) => (i < 128 ? String.fromCharCode(i) : null));
    else {
      try {
        const chars = [...new TextDecoder(label).decode(Uint8Array.from({ length: 256 }, (_, i) => i))];
        if (chars.length === 256) table = chars.map((c) => (c === String.fromCharCode(0xfffd) ? null : c));
      } catch { table = null; }
    }
    BIN_TABLES.set(label, table);
  }
  return BIN_TABLES.get(label);
}

// The encoding of an argument: 'utf-8' | 'utf-16le' | 'utf-16be' | a single-byte
// label; undefined — left out (UTF-8); null — one the analysis does not know.
// ANSI, OEM and Системная are those of a Russian Windows server.
export function binEncoding(x) {
  if (!x || x.omitted) return undefined;
  if (x.k === 'enum') {
    const m = /\.([^.]+)$/.exec(x.text);
    const name = m ? m[1].toLowerCase() : '';
    return { utf8: 'utf-8', utf16: 'utf-16le', ansi: 'windows-1251', 'системная': 'windows-1251', system: 'windows-1251', oem: 'ibm866' }[name] || null;
  }
  if (x.k !== 'str') return null;
  const name = x.v.trim().toLowerCase();
  if (name === 'utf-8' || name === 'utf8') return 'utf-8';
  if (name === 'utf-16' || name === 'utf-16le') return 'utf-16le';
  if (name === 'utf-16be') return 'utf-16be';
  return BIN_SINGLE[name] || null;
}

// Text to bytes; a character the encoding has not is «?»; a single-byte
// encoding has no BOM.
export function binEncode(text, enc, bom) {
  if (enc === 'utf-8') {
    const b = new TextEncoder().encode(text);
    return bom ? Uint8Array.from([0xef, 0xbb, 0xbf, ...b]) : b;
  }
  if (enc === 'utf-16le' || enc === 'utf-16be') {
    const out = bom ? (enc === 'utf-16le' ? [0xff, 0xfe] : [0xfe, 0xff]) : [];
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (enc === 'utf-16le') out.push(c & 255, c >> 8); else out.push(c >> 8, c & 255);
    }
    return Uint8Array.from(out);
  }
  const table = binTable(enc);
  if (!table) return null;
  const out = [];
  for (const ch of text) {
    const b = table.indexOf(ch);
    out.push(b < 0 ? 0x3f : b);
  }
  return Uint8Array.from(out);
}

// Bytes to text: a BOM decides the encoding over the one given; bytes that are
// no text of a Unicode encoding leave it unknown (1C's replacement differs from
// the browser's for some of them).
export function binDecode(bytes, enc) {
  let e = enc;
  let b = bytes;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) { e = 'utf-8'; b = b.subarray(3); }
  else if (b[0] === 0xff && b[1] === 0xfe) { e = 'utf-16le'; b = b.subarray(2); }
  else if (b[0] === 0xfe && b[1] === 0xff) { e = 'utf-16be'; b = b.subarray(2); }
  try {
    if (e === 'utf-8') return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b);
    if (e === 'utf-16le' || e === 'utf-16be') return b.length % 2 ? null : new TextDecoder(e, { fatal: true, ignoreBOM: true }).decode(b);
  } catch { return null; }
  const table = binTable(e);
  if (!table) return null;
  const chars = Array.from(b, (x) => table[x]);
  return chars.includes(null) ? null : chars.join('');
}

export const BINARY_FUNCTIONS = (() => {
  const S = (v) => ({ k: 'str', v: String(v) });
  const UNDEF = { k: 'undef' };
  const MISMATCH = (n) => ({ k: 'error', text: "Несоответствие типов (параметр номер '" + n + "')" });
  const HEX_FAIL = { k: 'error', text: 'Неверный формат шестнадцатеричной строки' };
  // Kinds the analysis is sure of: another type than the one wanted is an error.
  const SURE = new Set(['str', 'num', 'bool', 'date', 'undef', 'null', 'array', 'struct', 'type']);
  // The bytes of the argument of the kind wanted: bytes | an error | null (unknown).
  const want = (x, buffer) => {
    if (x && x.k === 'rec' && x.bytes) return !!x.buffer === buffer ? x.bytes : MISMATCH(1);
    return x && SURE.has(x.k) ? MISMATCH(1) : null;
  };
  const text = (x) => (x && x.k === 'str' ? x.v : x && SURE.has(x.k) ? MISMATCH(1) : null);
  // A function of the first argument: f(value) when it is of the kind wanted.
  const of = (get, f) => (a) => { const v = get(a[0]); return v == null || v.k === 'error' ? v : f(v, a); };
  const data = (x) => want(x, false);
  const buf = (x) => want(x, true);
  const flag = (x) => (!x || x.omitted ? false : x.k === 'bool' ? x.v : null);
  const fns = {};
  const def = (names, fn) => { for (const n of names.split(' ')) fns[n] = fn; };
  const fromText = (make) => of(text, (s, a) => {
    const enc = binEncoding(a[1]);
    const bom = flag(a[2]);
    if (enc === null || bom === null) return null;
    const b = binEncode(s, enc || 'utf-8', bom);
    return b ? make(b) : null;
  });
  const toText = (get) => of(get, (b, a) => {
    const enc = binEncoding(a[1]);
    if (enc === null) return null;
    const t = binDecode(b, enc || 'utf-8');
    return t == null ? null : S(t);
  });
  // Hex text: other characters skipped, an odd number of digits fails.
  const hexText = (make) => of(text, (s) => {
    const d = binNibbles(s);
    return d.length % 2 ? HEX_FAIL : make(binPairs(d));
  });
  // Base64 text: broken — Неопределено or empty data, as the function gives it.
  const base64Text = (make, broken) => of(text, (s) => {
    const r = binFromBase64(s);
    return !r ? null : r.broken ? broken : make(r.bytes);
  });

  def('получитьдвоичныеданныеизстроки getbinarydatafromstring', fromText(binData));
  def('получитьстрокуиздвоичныхданных getstringfrombinarydata', toText(data));
  def('получитьбуфердвоичныхданныхизстроки getbinarydatabufferfromstring', fromText((b) => binBuffer(b)));
  def('получитьстрокуизбуферадвоичныхданных getstringfrombinarydatabuffer', toText(buf));
  def('получитьhexстрокуиздвоичныхданных gethexstringfrombinarydata', of(data, (b) => (binOwnZip(b) ? null : S(binHex(b)))));
  def('получитьhexстрокуизбуферадвоичныхданных gethexstringfrombinarydatabuffer', of(buf, (b) => S(binHex(b))));
  def('получитьbase64строкуиздвоичныхданных getbase64stringfrombinarydata', of(data, (b) => (binOwnZip(b) ? null : S(binBase64(b, true)))));
  def('получитьbase64строкуизбуферадвоичныхданных getbase64stringfrombinarydatabuffer', of(buf, (b) => S(binBase64(b, true))));
  def('получитьдвоичныеданныеизhexстроки getbinarydatafromhexstring', hexText(binData));
  def('получитьбуфердвоичныхданныхизhexстроки getbinarydatabufferfromhexstring', hexText((b) => binBuffer(b)));
  // The two old functions give Неопределено of a plain value they do not take.
  const plainOr = (fn, own) => (a, ...rest) => (a[0] && ['num', 'str', 'date', 'bool', 'undef', 'null'].includes(a[0].k) && a[0].k !== own ? UNDEF : fn(a, ...rest));
  def('base64строка base64string', plainOr(fns['получитьbase64строкуиздвоичныхданных'], 'data'));
  def('base64значение base64value', plainOr(base64Text(binData, UNDEF), 'str'));
  def('получитьдвоичныеданныеизbase64строки getbinarydatafrombase64string', base64Text(binData, binData(new Uint8Array(0))));
  def('получитьбуфердвоичныхданныхизbase64строки getbinarydatabufferfrombase64string', base64Text((b) => binBuffer(b), binBuffer(new Uint8Array(0))));
  def('получитьбуфердвоичныхданныхиздвоичныхданных getbinarydatabufferfrombinarydata', of(data, (b) => binBuffer(b.slice())));
  def('получитьдвоичныеданныеизбуферадвоичныхданных getbinarydatafrombinarydatabuffer', of(buf, (b) => binData(b.slice())));
  // Base64 and Hex as bytes of their text; read back: Hex skips other characters
  // and drops a last odd digit, broken Base64 is empty.
  const hexBytes = (b) => { const d = binNibbles(BIN_TEXT(b)); return binPairs(d.slice(0, d.length - (d.length % 2))); };
  const base64Bytes = (b) => { const r = binFromBase64(BIN_TEXT(b)); return !r ? null : r.broken ? new Uint8Array(0) : r.bytes; };
  def('получитьbase64буфердвоичныхданныхизбуферадвоичныхданных getbase64binarydatabufferfrombinarydatabuffer', of(buf, (b) => binBuffer(BIN_ASCII(binBase64(b, true)))));
  def('получитьhexбуфердвоичныхданныхизбуферадвоичныхданных gethexbinarydatabufferfrombinarydatabuffer', of(buf, (b) => binBuffer(BIN_ASCII(binHex(b)))));
  def('получитьбуфердвоичныхданныхизbase64буферадвоичныхданных getbinarydatabufferfrombase64binarydatabuffer', of(buf, (b) => { const r = base64Bytes(b); return r && binBuffer(r); }));
  def('получитьбуфердвоичныхданныхизhexбуферадвоичныхданных getbinarydatabufferfromhexbinarydatabuffer', of(buf, (b) => binBuffer(hexBytes(b))));
  def('получитьbase64двоичныеданныеиздвоичныхданных getbase64binarydatafrombinarydata', of(data, (b) => binData(BIN_ASCII(binBase64(b, true)))));
  def('получитьhexдвоичныеданныеиздвоичныхданных gethexbinarydatafrombinarydata', of(data, (b) => binData(BIN_ASCII(binHex(b)))));
  def('получитьдвоичныеданныеизbase64двоичныхданных getbinarydatafrombase64binarydata', of(data, (b) => { const r = base64Bytes(b); return r && binData(r); }));
  def('получитьдвоичныеданныеизhexдвоичныхданных getbinarydatafromhexbinarydata', of(data, (b) => binData(hexBytes(b))));
  // Joining and splitting.
  const parts = (x, buffer) => {
    if (!x || x.k !== 'array') return x && SURE.has(x.k) ? MISMATCH(1) : null;
    const list = x.items.map((i) => want(i, buffer));
    if (list.some((v) => v && v.k === 'error')) return MISMATCH(1);
    return list.includes(null) ? null : list;
  };
  const join = (list, sep) => {
    const out = [];
    list.forEach((b, i) => { if (i && sep) out.push(...sep); out.push(...b); });
    return Uint8Array.from(out);
  };
  def('соединитьдвоичныеданные concatbinarydata', (a) => { const p = parts(a[0], false); return !p || p.k === 'error' ? p : binData(join(p)); });
  def('соединитьбуферыдвоичныхданных concatbinarydatabuffers', (a) => {
    const p = parts(a[0], true);
    if (!p || p.k === 'error') return p;
    const sep = a[1] && !a[1].omitted ? (a[1].k === 'rec' && a[1].buffer ? a[1].bytes : null) : [];
    return sep ? binBuffer(join(p, sep)) : null;
  });
  def('разделитьдвоичныеданные splitbinarydata', of(data, (b, a) => {
    const n = a[1];
    if (!n || n.k !== 'num') return null;
    if (!Number.isInteger(n.v)) return { k: 'error', text: 'Недопустимое значение числа' };
    if (n.v < 1) return { k: 'error', text: "Недопустимое значение параметра (параметр номер '2')" };
    const items = [];
    for (let i = 0; i < b.length || (i === 0 && !items.length); i += n.v) items.push(binData(b.slice(i, i + n.v)));
    return { k: 'array', items, conds: items.map(() => null) };
  }));
  return fns;
})();

// A method of БуферДвоичныхДанных over the forced arguments: a value, an error
// ({ k: 'error' }), null (the call stays unknown) or undefined (not a method of
// a buffer).
export function bufferMethod(rec, l, args) {
  const b = rec.bytes;
  const N = (v) => ({ k: 'num', v });
  const UNDEF = { k: 'undef' };
  const RANGE = { k: 'error', text: 'Значение индекса выходит за границы диапазона' };
  const given = (i) => args[i] && !args[i].omitted;
  const OVER = { k: 'error', text: 'Переполнение при работе с буфером' }, BAD_NUMBER = { k: 'error', text: 'Недопустимое значение числа' };
  const int = (i, def) => (!given(i) ? def : args[i].k === 'num' ? Math.trunc(args[i].v) : null);
  const other = (i) => (args[i] && args[i].k === 'rec' && args[i].buffer ? args[i].bytes : null);
  const big = (i) => (given(i) ? (args[i].k === 'enum' ? /\.BigEndian$/i.test(args[i].text) : null) : rec.bigEndian);
  const writable = () => !rec.readOnly;
  switch (l) {
    case 'получить': case 'get': { const p = int(0); return p == null ? null : p >= 0 && p < b.length ? N(b[p]) : RANGE; }
    case 'установить': case 'set': {
      const p = int(0), v = int(1);
      if (p == null || v == null || v < 0 || v > 255 || !writable()) return null;
      if (p < 0 || p >= b.length) return RANGE;
      b[p] = v;
      return UNDEF;
    }
    case 'прочитать': case 'read': {
      const p = int(0), n = int(1, null);
      if (p == null || n == null || n < 0) return null;
      return p >= 0 && p + n <= b.length ? binBuffer(b.slice(p, p + n), rec.bigEndian) : p > b.length ? OVER : RANGE;
    }
    // A slice shares the bytes of the buffer.
    case 'получитьсрез': case 'getslice': {
      const p = int(0), n = int(1, b.length - (int(0) || 0));
      if (p == null || n == null || n < 0) return null;
      return p >= 0 && p + n <= b.length ? binBuffer(b.subarray(p, p + n), rec.bigEndian) : p > b.length ? OVER : RANGE;
    }
    case 'скопировать': case 'copy': return binBuffer(b.slice(), rec.bigEndian);
    case 'перевернуть': case 'reverse': return binBuffer(b.slice().reverse(), rec.bigEndian);
    case 'соединить': case 'concat': { const o = other(0); return o ? binBuffer(Uint8Array.from([...b, ...o]), rec.bigEndian) : null; }
    case 'разделить': case 'split': {
      const sep = other(0);
      if (!sep || !sep.length) return null;
      const items = [];
      let from = 0;
      for (let i = 0; i + sep.length <= b.length; i++) {
        if (sep.every((x, k) => b[i + k] === x)) { items.push(binBuffer(b.slice(from, i), rec.bigEndian)); from = i + sep.length; i += sep.length - 1; }
      }
      items.push(binBuffer(b.slice(from), rec.bigEndian));
      return { k: 'array', items, conds: items.map(() => null) };
    }
    case 'записать': case 'write': {
      const p = int(0), o = other(1);
      const n = o ? int(2, o.length) : null;
      if (p == null || !o || n == null || n < 0 || n > o.length || !writable()) return null;
      if (p < 0 || p + n > b.length) return p > b.length ? OVER : RANGE;
      b.set(o.subarray(0, n), p);
      return UNDEF;
    }
    case 'инвертировать': case 'invert': {
      const p = int(0, 0);
      const n = p == null ? null : int(1, b.length - p);
      if (p == null || n == null || n < 0 || !writable()) return null;
      if (p < 0 || p + n > b.length) return p > b.length ? OVER : RANGE;
      for (let i = p; i < p + n; i++) b[i] = ~b[i] & 255;
      return UNDEF;
    }
    case 'записатьпобитовоеи': case 'writebitwiseand': case 'записатьпобитовоеили': case 'writebitwiseor':
    case 'записатьпобитовоеине': case 'writebitwiseandnot': case 'записатьпобитовоеисключительноеили': case 'writebitwisexor': {
      const p = int(0), o = other(1);
      const n = o ? int(2, Math.min(o.length, b.length - (p || 0))) : null;
      if (p == null || !o || n == null || n < 0 || n > o.length || !writable()) return null;
      if (p < 0 || p + n > b.length) return p > b.length ? OVER : RANGE;
      const op = { записатьпобитовоеи: 'and', writebitwiseand: 'and', записатьпобитовоеили: 'or', writebitwiseor: 'or', записатьпобитовоеине: 'andnot', writebitwiseandnot: 'andnot' }[l] || 'xor';
      for (let i = 0; i < n; i++) {
        const x = b[p + i], y = o[i];
        b[p + i] = op === 'and' ? x & y : op === 'or' ? x | y : op === 'andnot' ? x & ~y & 255 : x ^ y;
      }
      return UNDEF;
    }
    case 'прочитатьцелое16': case 'readint16': case 'прочитатьцелое32': case 'readint32': case 'прочитатьцелое64': case 'readint64': {
      const size = /16$/.test(l) ? 2 : /32$/.test(l) ? 4 : 8;
      const p = int(0), be = big(1);
      if (p == null || be == null) return null;
      if (p < 0 || p + size > b.length) return RANGE;
      let v = 0n;
      for (let i = 0; i < size; i++) v = (v << 8n) | BigInt(b[be ? p + i : p + size - 1 - i]);
      return v > BigInt(Number.MAX_SAFE_INTEGER) ? { k: 'num', v: Number(v), d: v, s: 0 } : N(Number(v));
    }
    case 'записатьцелое16': case 'writeint16': case 'записатьцелое32': case 'writeint32': case 'записатьцелое64': case 'writeint64': {
      const size = /16$/.test(l) ? 2 : /32$/.test(l) ? 4 : 8;
      const p = int(0), v = int(1), be = big(2);
      if (p == null || v == null || be == null || !writable()) return null;
      if (p < 0 || p + size > b.length) return RANGE;
      if (v < 0 || !Number.isInteger(args[1].v)) return BAD_NUMBER;
      let x = BigInt(v);
      if (x >= 1n << BigInt(size * 8)) return BAD_NUMBER;
      for (let i = 0; i < size; i++) { b[be ? p + size - 1 - i : p + i] = Number(x & 255n); x >>= 8n; }
      return UNDEF;
    }
    case 'установитьтолькочтение': case 'setreadonly': rec.readOnly = true; return UNDEF;
    default: return undefined;
  }
}
