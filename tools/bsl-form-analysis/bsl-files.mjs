// Files, streams, text files and HTTP of a run, all in memory: nothing is read from the disk
// or sent. Files come from the mocks (files: { "C:\\Обмен\\заказ.xml": "текст" }) and from the
// code itself; a file neither gave is a question (kind file), and with files given one that is
// absent fails as in 1C. Responses come from http: { "GET https://сервер/адрес": … }; one not
// given is a question (kind http). Behaviour as 1C 8.3.27 has it (bsl-host.1c.json).
import { newProxy } from './bsl-items.mjs';
import { hostRec, hostRaw, hRaw, hSet, hKnown, hStr, hNum, hOk } from './bsl-host.mjs';
import { numberIn } from './bsl-builtins.mjs';
import { dateSeconds, secondsDate } from './mocks.mjs';
import { binData, binBuffer, binEncoding, binEncode, binDecode } from './bsl-binary.mjs';
import { hashCrc32, hashCrcStep, hashHmacSha1, hashPbkdf2, hashAesCtr } from './bsl-hash.mjs';

const FS_TEMP = 'C:\\Temp\\';
const fsPath = (p) => { const s = String(p).replace(/\//g, '\\'); return s.length > 3 ? s.replace(/(?!^)\\+$/, '') : s; };
const fsKey = (p) => fsPath(p).toLowerCase();
const fsDir = (p) => { const s = fsPath(p); const i = s.lastIndexOf('\\'); return i < 0 ? '' : s.slice(0, i); };
const fsName = (p) => { const s = fsPath(p); return s.slice(s.lastIndexOf('\\') + 1); };

// Bytes of a mock: a text (UTF-8), { base64 }, { text, encoding }, an object — its JSON.
export function mockBytes(h, x) {
  if (x && typeof x === 'object' && typeof x.base64 === 'string') { const r = h.fromBase64(x.base64); return r && r.bytes; }
  if (x && typeof x === 'object' && typeof x.text === 'string') return binEncode(x.text, binEncoding({ k: 'str', v: x.encoding || 'utf-8' }) || 'utf-8', !!x.bom);
  return binEncode(typeof x === 'string' ? x : JSON.stringify(x, null, 1), 'utf-8', false);
}

// The file system of the run: key -> raw { path, bytes } | raw { path, dir } | raw null (deleted).
function fsBox(h) {
  if (h.fs) return h.fs;
  const box = new Map();
  h.fs = { rec: { type: 'Файлы', state: box }, closed: !!h.mocks.files, temp: 0 };
  for (const [path, x] of Object.entries(h.mocks.files || {})) {
    const dir = /[\\/]$/.test(path) || (x && typeof x === 'object' && x.dir === true);
    box.set(fsKey(path), hostRaw(x === null ? null : dir ? { path: fsPath(path), dir: true } : { path: fsPath(path), bytes: mockBytes(h, x) }));
  }
  return h.fs;
}
// { path, bytes } | { path, dir } | false (absent) | null (not known).
function fsLook(h, path) {
  const fs = fsBox(h);
  const key = fsKey(path);
  const slot = fs.rec.state.get(key);
  if (slot && slot.k !== 'raw') return null;
  if (slot && slot.v) return slot.v;
  if (slot) return false;
  for (const x of fs.rec.state.values()) if (x.k === 'raw' && x.v && fsKey(x.v.path).startsWith(key + '\\')) return { path: fsPath(path), dir: true };
  // Its folder was made or deleted by the code: what is not in it is not there.
  for (let d = fsDir(path); d; d = fsDir(d)) { const up = fs.rec.state.get(fsKey(d)); if (up && up.k === 'raw' && (up.v === null || up.v.made)) return false; if (up && up.k !== 'raw') return null; }
  return fs.closed ? false : null;
}
const fsAsk = (h, path) => { h.gap('file', path); return null; };
const fsMissing = (h, path) => {
  const up = fsDir(path);
  return (up && fsLook(h, up) === false ? 'Каталог' : 'Файл') + " не обнаружен '" + path + "'";
};
// The bytes of a file: null — not known (asked); an absent one fails.
function fsRead(h, path) {
  const f = fsLook(h, path);
  if (f === null) return fsAsk(h, path);
  // A temporary name nothing seen wrote to: a call not followed may have (closed: the mocks say all).
  const slot = fsBox(h).rec.state.get(fsKey(path));
  if (!f && slot && slot.v === 0 && !fsBox(h).closed) return fsAsk(h, path);
  if (!f || f.dir) h.fail(fsMissing(h, path), h.hostNode);
  return f.bytes || fsAsk(h, path);
}
function fsWrite(h, path, bytes, extra) {
  // bytes: null — the file is there, what is in it is not known.
  hSet(h, fsBox(h).rec, fsKey(path), hostRaw({ path: fsPath(path), bytes, ...extra }));
}
const fsEffect = (h, text) => h.action('file', text, h.hostNode);
const fsUnder = (h, path) => [...fsBox(h).rec.state.values()].filter((x) => x.k === 'raw' && x.v && fsKey(x.v.path).startsWith(fsKey(path) + '\\')).map((x) => x.v);

export function fsTemp(h, ext) {
  const fs = fsBox(h);
  const path = FS_TEMP + 'v8_1C00_' + (++fs.temp) + '.' + (ext ? String(ext).replace(/^\./, '') : 'tmp');
  hSet(h, fs.rec, fsKey(path), hostRaw(0)); // 0 — the name is given out, nothing is written yet
  return path;
}

// ---------- encodings and line ends ----------
// A text file without an encoding given is ANSI unless a BOM says other (as 1C reads it).
const fileText = (bytes, enc) => binDecode(bytes, enc || 'windows-1251');
const crlf = (t) => t.replace(/\r\n|\r|\n/g, '\r\n');
const lf = (t) => t.replace(/\r\n/g, '\n');
// undefined — none given, null — not known.
const encOf = (x) => (hOk(x) ? binEncoding(x) : undefined);

// ---------- Файл and the functions of files ----------
const enumTime = (d) => ({ k: 'date', v: d });
const fsShift = (d, s) => (s ? secondsDate(dateSeconds(d) + s) : d);
const FILE_OBJECT = {
  closed: true,
  get(h, rec, l) {
    const p = rec.path;
    if (p == null) return /^(имя|name|полноеимя|fullname|путь|path|расширение|extension|имябезрасширения|basename|существует|exist)$/.test(l) ? null : undefined;
    const name = fsName(p);
    // «.gitignore» is all extension; the name after the last dot.
    const dot = name.lastIndexOf('.');
    switch (l) {
      case 'имя': case 'name': return h.str(name);
      case 'полноеимя': case 'fullname': return h.str(fsPath(p));
      case 'путь': case 'path': { const d = fsDir(p); return h.str(d ? d + '\\' : ''); }
      case 'расширение': case 'extension': return h.str(dot < 0 ? '' : name.slice(dot));
      case 'имябезрасширения': case 'basename': return h.str(dot < 0 ? name : name.slice(0, dot));
      default: return undefined;
    }
  },
  method(h, rec, l, args) {
    if (!/^(существует|exists?|этофайл|isfile|этокаталог|isdirectory|размер|size|получитьвремяизменения|getmodificationtime|получитьуниверсальноевремяизменения|getmodificationuniversaltime|получитьтолькочтение|getreadonly|получитьневидимость|gethidden|установитьвремяизменения|setmodificationtime|установитьуниверсальноевремяизменения|setmodificationuniversaltime|установитьтолькочтение|setreadonly|установитьневидимость|sethidden)$/.test(l)) return undefined;
    if (rec.path == null) return null;
    const f = fsLook(h, rec.path);
    if (f === null) return fsAsk(h, rec.path);
    if (/^(существует|exists?)$/.test(l)) return h.bool(!!f);
    if (!f) h.fail('Ошибка доступа к файлу: ' + fsPath(rec.path), h.hostNode);
    if (/^(этофайл|isfile)$/.test(l)) return h.bool(!f.dir);
    if (/^(этокаталог|isdirectory)$/.test(l)) return h.bool(!!f.dir);
    if (/^(размер|size)$/.test(l)) return f.dir ? h.num(0) : f.bytes ? h.num(f.bytes.length) : fsAsk(h, rec.path);
    const now = h.now(), apart = now ? dateSeconds(now.local) - dateSeconds(now.universal) : 0, world = /универс|universal/.test(l), x = args[0];
    if (/^(получить|get)/.test(l)) {
      if (/время|time/.test(l)) return !now ? null : enumTime(fsShift(f.time ?? now.local, world ? -apart : 0));
      return h.bool(!!(/невидим|hidden/.test(l) ? f.hidden : f.readOnly));
    }
    // What the code set is what it reads.
    if (x && (x.k === 'date' || x.k === 'bool')) {
      const kept = x.k === 'date' ? { time: fsShift(x.v, world ? apart : 0) } : /невидим|hidden/.test(l) ? { hidden: x.v } : { readOnly: x.v };
      hSet(h, fsBox(h).rec, fsKey(rec.path), hostRaw({ ...f, ...kept }));
    }
    return h.UNDEF;
  },
};
// A full path without its «.» and «..».
function fsPlain(p) {
  const s = p == null ? p : fsPath(p);
  if (s == null || !/^[a-z]:\\/i.test(s) || !/\\\.\.?(\\|$)/.test(s)) return p;
  const out = [];
  for (const x of s.split('\\')) if (x === '..') { if (out.length > 1) out.pop(); } else if (x !== '.') out.push(x);
  return out.join('\\') + (out.length === 1 ? '\\' : '');
}
export function newFile(h, path) { const rec = hostRec(h, 'Файл', FILE_OBJECT, {}); rec.path = fsPlain(path); return rec; }

// *.txt as the mask of НайтиФайлы.
const fsMask = (m) => new RegExp('^' + m.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');

export const FILE_FUNCTIONS = (() => {
  const fns = {};
  const def = (names, fn) => { for (const n of names.split(' ')) fns[n] = fn; };
  def('получитьимявременногофайла gettempfilename', (h, a) => (hOk(a[0]) && hStr(a[0]) == null ? null : h.str(fsTemp(h, hStr(a[0])))));
  def('каталогвременныхфайлов tempfilesdir', (h) => h.str(FS_TEMP));
  def('получитьмаскувсефайлы getallfilesmask', (h) => h.str('*.*'));
  def('создатькаталог createdirectory', (h, a) => {
    const p = hStr(a[0]);
    if (p == null) return null;
    const known = fsLook(h, p);
    if (!known) hSet(h, fsBox(h).rec, fsKey(p), hostRaw({ path: fsPath(p), dir: true, made: known === false }));
    fsEffect(h, 'СоздатьКаталог ' + p);
    return h.UNDEF;
  });
  def('удалитьфайлы deletefiles', (h, a) => {
    const p = hStr(a[0]);
    if (p == null) return null;
    const box = fsBox(h).rec;
    if (hOk(a[1])) {
      if (hStr(a[1]) == null) return null;
      const mask = fsMask(a[1].v.replace(/^\*\.\*$/, '*'));
      for (const f of fsUnder(h, p)) if (fsKey(fsDir(f.path)) === fsKey(p) && mask.test(fsName(f.path))) hSet(h, box, fsKey(f.path), hostRaw(null));
    } else {
      for (const f of fsUnder(h, p)) hSet(h, box, fsKey(f.path), hostRaw(null));
      hSet(h, box, fsKey(p), hostRaw(null));
    }
    fsEffect(h, 'УдалитьФайлы ' + p + (hOk(a[1]) ? ' ' + a[1].v : ''));
    return h.UNDEF;
  });
  const move = (h, a, drop) => {
    const from = hStr(a[0]), to = hStr(a[1]);
    if (from == null || to == null) return null;
    const f = fsLook(h, from);
    if (f === null) { fsAsk(h, from); fsWrite(h, to, null); return h.UNDEF; }
    if (!f || f.dir) {
      const why = fsMissing(h, from);
      h.fail(drop ? why : "Ошибка копирования файлов из '" + from + "' в '" + to + "' : " + why.replace(/ '.*$/, ''), h.hostNode);
    }
    fsWrite(h, to, f.bytes);
    if (drop) hSet(h, fsBox(h).rec, fsKey(from), hostRaw(null));
    fsEffect(h, (drop ? 'ПереместитьФайл ' : 'КопироватьФайл ') + from + ' → ' + to);
    return h.UNDEF;
  };
  def('копироватьфайл filecopy', (h, a) => move(h, a, false));
  def('переместитьфайл movefile', (h, a) => move(h, a, true));
  def('найтифайлы findfiles', (h, a) => {
    const p = hStr(a[0]);
    if (p == null || (hOk(a[1]) && hStr(a[1]) == null) || (hOk(a[2]) && a[2].k !== 'bool')) return null;
    const fs = fsBox(h);
    // The files of a folder the code did not make are known when the mocks give the files.
    if ([...fs.rec.state.values()].some((x) => x.k !== 'raw')) return null;
    const own = fs.rec.state.get(fsKey(p));
    if (!fs.closed && !(own && (own.v === null || own.v.made))) return fsAsk(h, hOk(a[1]) ? fsPath(p) + '\\' + a[1].v : p);
    // Without a mask — the file or the folder itself.
    if (!hOk(a[1])) { const f = fsLook(h, p); return h.array(f ? [newFile(h, f.path)] : []); }
    const mask = fsMask(a[1].v.replace(/^\*\.\*$/, '*'));
    const deep = hOk(a[2]) && a[2].v;
    const seen = new Map();
    for (const f of fsUnder(h, p)) {
      const rest = f.path.slice(fsPath(p).length + 1).split('\\');
      for (let i = 1; i <= (deep ? rest.length : 1); i++) { const full = fsPath(p) + '\\' + rest.slice(0, i).join('\\'); if (mask.test(rest[i - 1])) seen.set(fsKey(full), full); }
    }
    return h.array([...seen.values()].sort((x, y) => (x.toLowerCase() < y.toLowerCase() ? -1 : 1)).map((x) => newFile(h, x)));
  });
  def('разделитьфайл splitfile', (h, a) => {
    const p = hStr(a[0]);
    if (p == null || !a[1] || a[1].k !== 'num' || a[1].v < 1) return null;
    const bytes = fsRead(h, p);
    if (!bytes) return null;
    const names = [];
    for (let i = 0; i < bytes.length; i += a[1].v) { const name = (hStr(a[2]) ? fsPath(a[2].v) + '\\' + fsName(p) : p) + '.' + String(names.length + 1).padStart(3, '0'); fsWrite(h, name, bytes.slice(i, i + a[1].v)); names.push(name); }
    return h.array(names.map((n) => h.str(n)));
  });
  def('объединитьфайлы mergefiles', (h, a) => {
    const to = hStr(a[1]);
    if (to == null || !a[0] || a[0].k !== 'array') return null;
    const parts = a[0].items.map((x) => { const n = h.force(x); return n.k === 'str' ? fsRead(h, n.v) : null; });
    fsWrite(h, to, parts.includes(null) ? null : fsJoin(parts));
    return h.UNDEF;
  });
  return fns;
})();
const fsJoin = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };

// The text of a file or of a stream for a reader of XML or JSON; null — not known.
export function fileTextOf(h, arg, enc) {
  const p = hStr(arg);
  const bytes = p == null ? null : fsRead(h, p);
  if (!bytes) return null;
  if (enc !== 'xml' ) return binDecode(bytes, enc);
  const m = /^<\?xml[^>]*encoding\s*=\s*["']([^"']+)/.exec(String.fromCharCode(...bytes.slice(0, 200)));
  return binDecode(bytes, (m && binEncoding({ k: 'str', v: m[1] })) || 'utf-8');
}
// A text file as ТекстовыйДокумент reads it: LF between the lines.
export function textOfFile(h, path, enc) { const b = fsRead(h, path); const t = b ? fileText(b, enc) : null; return t == null ? null : lf(t); }
export function streamTextOf(h, stream, enc) {
  const bytes = streamBytes(h, stream);
  return bytes ? binDecode(bytes, enc) : null;
}
// What ЗаписьJSON and ЗаписьXML leave in the file they opened.
// enc — the encoding's name or null (UTF-8); the target — a path or a stream.
export function writeTextFile(h, target, text, enc, bom = true) {
  const bytes = text == null ? null : binEncode(crlf(text), enc || 'utf-8', bom);
  if (typeof target === 'string') writeDataFile(h, target, bytes); else streamPut(h, target, bytes);
}
export function writeDataFile(h, path, bytes) { fsWrite(h, path, bytes); fsEffect(h, 'Записан файл ' + path); }
export const readDataFile = fsRead;

// ---------- ЧтениеТекста, ЗаписьТекста ----------
export const TEXT_READER = {
  open(h, rec, args) {
    if (!hOk(args[0])) return;
    const enc = encOf(args[1]);
    const bytes = args[0].k === 'str' ? fsRead(h, args[0].v) : streamBytes(h, args[0]);
    // The separator of lines and the one converted, when given.
    const plain = !hOk(args[2]) && !hOk(args[3]);
    const text = bytes && enc !== null && plain ? fileText(bytes, enc) : null;
    hSet(h, rec, 'text', text == null ? null : h.str(lf(text)));
    hSet(h, rec, 'pos', hNum(0));
  },
  method(h, rec, l, args) {
    if (l === 'открыть' || l === 'open') { TEXT_READER.open(h, rec, args); return h.UNDEF; }
    if (l === 'закрыть' || l === 'close') { hSet(h, rec, 'text', h.str('')); hSet(h, rec, 'pos', hNum(0)); return h.UNDEF; }
    if (!/^(прочитать|read|прочитатьстроку|readline)$/.test(l)) return undefined;
    const text = hKnown(rec, 'text'), pos = hKnown(rec, 'pos');
    if (text === undefined || pos === undefined) { hSet(h, rec, 'pos', null); return null; }
    if (pos >= text.length) return h.UNDEF;
    let end, next;
    if (l === 'прочитатьстроку' || l === 'readline') {
      const sep = hOk(args[0]) ? hStr(args[0]) : '\n';
      if (!sep) return null;
      const i = text.indexOf(sep, pos);
      end = i < 0 ? text.length : i;
      next = i < 0 ? end : i + sep.length;
    } else {
      if (hOk(args[0]) && args[0].k !== 'num') return null;
      end = next = hOk(args[0]) ? Math.min(text.length, pos + Math.trunc(args[0].v)) : text.length;
    }
    hSet(h, rec, 'pos', hNum(next));
    return h.str(text.slice(pos, end));
  },
};
export function newTextReader(h, args) { const rec = hostRec(h, 'ЧтениеТекста', TEXT_READER, { text: h.str(''), pos: hNum(0) }); TEXT_READER.open(h, rec, args); return rec; }

// The file holds what is written from the first step: a run reads it back without Закрыть too.
export const TEXT_WRITER = {
  // (Файл, Кодировка, РазделительСтрок, Дописывать, КонвертируемыйРазделитель, ЗаписатьМетку)
  open(h, rec, args) {
    if (!hOk(args[0])) return;
    const enc = encOf(args[1]);
    const add = hOk(args[3]) ? (args[3].k === 'bool' ? args[3].v : null) : false;
    const sep = hOk(args[2]) ? hStr(args[2]) : '\r\n';
    if (args[0].k !== 'str' && !(args[0].k === 'rec' && args[0].host === STREAM)) { hSet(h, rec, 'open', null); return; }
    rec.target = args[0];
    rec.enc = enc === null || hOk(args[4]) || sep == null ? null : enc || 'utf-8';
    rec.sep = sep;
    hSet(h, rec, 'open', h.bool(true));
    if (args[0].k !== 'str') return;
    const old = add ? fsLook(h, args[0].v) : false;
    const bom = (rec.enc === 'utf-8' || (rec.enc || '').startsWith('utf-16')) && !(hOk(args[5]) && args[5].k === 'bool' && !args[5].v);
    if (add === null || old === null || rec.enc === null) fsWrite(h, args[0].v, null);
    else fsWrite(h, args[0].v, old && !old.dir ? old.bytes : binEncode('', rec.enc, bom));
    fsEffect(h, 'Записан файл ' + args[0].v);
  },
  method(h, rec, l, args) {
    if (l === 'открыть' || l === 'open') { TEXT_WRITER.open(h, rec, args); return h.UNDEF; }
    if (l === 'закрыть' || l === 'close') { hSet(h, rec, 'open', h.bool(false)); return h.UNDEF; }
    if (!/^(записать|write|записатьстроку|writeline)$/.test(l)) return undefined;
    if (!rec.target) return null;
    const s = !args.length || args[0].omitted ? '' : hOk(args[0]) ? h.text(args[0]) : '';
    const line = l === 'записатьстроку' || l === 'writeline';
    const end = !line ? '' : hOk(args[1]) ? hStr(args[1]) : rec.sep;
    const bytes = s == null || end == null || rec.enc === null ? null : binEncode(crlf(s + end), rec.enc, false);
    if (rec.target.k !== 'str') { streamPut(h, rec.target, bytes); return h.UNDEF; }
    const f = fsLook(h, rec.target.v);
    fsWrite(h, rec.target.v, bytes && f && !f.dir && f.bytes ? fsJoin([f.bytes, bytes]) : null);
    return h.UNDEF;
  },
};
export function newTextWriter(h, args) { const rec = hostRec(h, 'ЗаписьТекста', TEXT_WRITER, { open: h.bool(false) }); TEXT_WRITER.open(h, rec, args); return rec; }

// ---------- streams ----------
export const STREAM = {
  get(h, rec, l) {
    if (l === 'доступноизменениепозиции' || l === 'canseek') return h.bool(true);
    if (l === 'доступнозапись' || l === 'доступназапись' || l === 'canwrite') return h.bool(!rec.readOnly);
    if (l === 'доступночтение' || l === 'canread') return h.bool(!rec.writeOnly);
    if (l === 'имяфайла' || l === 'filename') return rec.path != null ? h.str(rec.path) : undefined;
    return undefined;
  },
  method(h, rec, l, args) {
    const bytes = hRaw(rec, 'bytes'), pos = hKnown(rec, 'pos');
    const n = (i) => (args[i] && args[i].k === 'num' && Number.isInteger(args[i].v) ? args[i].v : null);
    if (hRaw(rec, 'shut') && !/^(закрыть|close|текущаяпозиция|currentposition|закрытьиполучитьдвоичныеданные|closeandgetbinarydata)$/.test(l)) h.fail('Ошибка обращения к закрытому потоку', h.hostNode);
    switch (l) {
      case 'размер': case 'size': return bytes ? h.num(bytes.length) : null;
      case 'текущаяпозиция': case 'currentposition': return pos === undefined ? null : h.num(pos);
      case 'сброситьбуферы': case 'flush': return h.UNDEF;
      case 'закрыть': case 'close': hSet(h, rec, 'shut', hostRaw(true)); return h.UNDEF;
      case 'закрытьиполучитьдвоичныеданные': case 'closeandgetbinarydata': if (rec.path != null) return undefined; hSet(h, rec, 'shut', hostRaw(true)); return bytes ? binData(bytes.slice()) : null;
      case 'установитьразмер': case 'setsize': { if (args[0] && args[0].k === 'num' && (args[0].v < 0 || !Number.isInteger(args[0].v))) h.fail('Недопустимое значение числа', h.hostNode); const size = n(0); const next = new Uint8Array(size || 0); if (size != null && bytes) next.set(bytes.slice(0, size)); streamSet(h, rec, size == null || !bytes ? null : next); return h.UNDEF; }
      case 'перейти': case 'seek': {
        if (args.length < 2) h.fail('Недостаточно фактических параметров', h.hostNode);
        const at = args[1] && args[1].k === 'enum' ? /\.(Начало|Begin)$/i.test(args[1].text) ? 0 : /\.(Конец|End)$/i.test(args[1].text) ? bytes && bytes.length : pos : hOk(args[1]) ? null : 0;
        const to = n(0) == null || at == null ? null : n(0) + at;
        hSet(h, rec, 'pos', to == null ? null : hNum(to));
        return to == null ? null : h.num(to);
      }
      case 'записать': case 'write': {
        if (rec.readOnly) h.fail('Попытка записи в поток не поддерживающий запись', h.hostNode);
        const b = args[0] && args[0].k === 'rec' && args[0].buffer ? args[0].bytes : null;
        const from = hOk(args[1]) ? n(1) : 0, size = hOk(args[2]) ? n(2) : b ? b.length - (from || 0) : null;
        streamPut(h, rec, b && from != null && size != null ? b.slice(from, from + size) : null);
        return h.UNDEF;
      }
      case 'прочитать': case 'read': {
        if (rec.writeOnly) h.fail('Попытка чтения из потока не поддерживающего чтение', h.hostNode);
        const b = args[0] && args[0].k === 'rec' && args[0].buffer ? args[0].bytes : null;
        const from = n(1), size = n(2);
        if (!b || from == null || size == null || !bytes || pos === undefined || h.forked()) { hSet(h, rec, 'pos', null); return null; }
        const part = bytes.slice(pos, pos + size);
        b.set(part.slice(0, b.length - from), from);
        hSet(h, rec, 'pos', hNum(pos + part.length));
        return h.num(part.length);
      }
      case 'копироватьв': case 'copyto': {
        if (!args[0] || args[0].host !== STREAM) return null;
        streamPut(h, args[0], bytes && pos !== undefined ? bytes.slice(pos) : null);
        if (bytes) hSet(h, rec, 'pos', hNum(bytes.length));
        return h.UNDEF;
      }
      case 'получитьпотоктолькодлячтения': case 'getreadonlystream': { const r = streamView(h, rec); r.readOnly = true; return r; }
      default: return undefined;
    }
  },
};
function streamSet(h, rec, bytes) {
  hSet(h, rec, 'bytes', bytes ? hostRaw(bytes) : null);
  if (rec.path != null) fsWrite(h, rec.path, bytes);
}
export function streamPut(h, rec, part) {
  const bytes = hRaw(rec, 'bytes'), pos = hKnown(rec, 'pos');
  if (!part || !bytes || pos === undefined) { streamSet(h, rec, null); hSet(h, rec, 'pos', null); return; }
  const next = new Uint8Array(Math.max(bytes.length, pos + part.length));
  next.set(bytes);
  next.set(part, pos);
  streamSet(h, rec, next);
  hSet(h, rec, 'pos', hNum(pos + part.length));
}
// Файловые потоки and streams in memory are the same but for the file under them.
export function newStream(h, bytes, path) {
  const rec = hostRec(h, path == null ? 'ПотокВПамяти' : 'ФайловыйПоток', STREAM, { bytes: bytes ? hostRaw(bytes) : { k: 'unknown', text: 'Поток' }, pos: hNum(0) });
  if (path != null) rec.path = path;
  return rec;
}
// The stream a reader, a writer or a view gives: a Поток of its own over the same bytes and place.
function streamView(h, s) { const r = newStream(h, null); r.type = r.shown = 'Поток'; r.state = s.state; if (s.readOnly) r.readOnly = true; if (s.path != null) r.path = s.path; return r; }
// What is left in a stream (or the data itself); the stream is read to its end.
function streamBytes(h, x) {
  if (x && x.k === 'rec' && x.bytes) return x.bytes;
  if (!x || x.k !== 'rec' || x.host !== STREAM) return null;
  const bytes = hRaw(x, 'bytes'), pos = hKnown(x, 'pos');
  if (!bytes || pos === undefined) return null;
  hSet(h, x, 'pos', hNum(bytes.length));
  return bytes.slice(pos);
}
export const FILE_STREAMS = {
  method(h, rec, l, args) {
    const m = /^(открыть|open|создать|create|открытьдлячтения|openforread|открытьдлязаписи|openforwrite|открытьдлядописывания|openforappend|создатьвременныйфайл|createtempfile)$/.exec(l);
    if (!m) return undefined;
    if (/temp|временный/.test(l)) return newStream(h, new Uint8Array(0), fsTemp(h));
    const p = hStr(args[0]);
    if (p == null) return null;
    // (ИмяФайла, Режим, Доступ)
    const access = args[2] && args[2].k === 'enum' ? args[2].text.replace(/^.*\./, '').toLowerCase() : hOk(args[2]) ? null : '';
    const mode = l === 'открыть' || l === 'open' ? (args[1] && args[1].k === 'enum' ? args[1].text.replace(/^.*\./, '').toLowerCase() : null) : l;
    if (mode == null || access == null) return null;
    const fresh = /^(создать|create|создатьновый|createnew)$/.test(mode);
    const reads = /^(открыть|open|открытьдлячтения|openforread|обрезать|truncate)$/.test(mode);
    let bytes = new Uint8Array(0);
    if (!fresh) { const f = fsLook(h, p); bytes = reads || f === null ? fsRead(h, p) : f && !f.dir ? f.bytes : bytes; }
    if (/^(обрезать|truncate)$/.test(mode) && bytes) bytes = new Uint8Array(0);
    if (!bytes) return null;
    const s = newStream(h, bytes, p);
    if (l !== 'открыть' && l !== 'open' ? /записи|write|допис|append/.test(mode) : /^(запись|write)$/.test(access)) s.writeOnly = true;
    if (/чтения|read/.test(mode) || /^(чтение|read)$/.test(access)) s.readOnly = true;
    else { fsWrite(h, p, bytes); fsEffect(h, 'Записан файл ' + p); }
    if (/допис|append/.test(mode)) hSet(h, s, 'pos', hNum(bytes.length));
    return s;
  },
};

// Новый ФайловыйПоток(ИмяФайла, Режим, Доступ)
export const openFileStream = (h, args) => FILE_STREAMS.method(h, null, 'открыть', args);

// ---------- ЗаписьДанных, ЧтениеДанных ----------
const DATA_INT = { 'записатьбайт': 1, writebyte: 1, 'записатьцелое16': 2, writeint16: 2, 'записатьцелое32': 4, writeint32: 4, 'записатьцелое64': 8, writeint64: 8,
  'прочитатьбайт': 1, readbyte: 1, 'прочитатьцелое16': 2, readint16: 2, 'прочитатьцелое32': 4, readint32: 4, 'прочитатьцелое64': 8, readint64: 8 };
const bigOrder = (x) => !!x && x.k === 'enum' && /\.BigEndian$/i.test(x.text);
function intBytes(v, size, big) {
  if (!Number.isInteger(v) || v < 0 || v >= 2 ** (size * 8) || (size === 8 && !Number.isSafeInteger(v))) return null;
  const out = new Uint8Array(size);
  let x = BigInt(v);
  for (let i = 0; i < size; i++) { out[big ? size - 1 - i : i] = Number(x & 255n); x >>= 8n; }
  return out;
}
const dataProps = (h, rec, l) => {
  if (rec.props.has(l)) return rec.props.get(l);
  switch (l) {
    case 'порядокбайтов': case 'byteorder': return { k: 'enum', text: 'ПорядокБайтов.' + (rec.big ? 'BigEndian' : 'LittleEndian') };
    case 'кодировкатекста': case 'textencoding': return rec.encName;
    case 'разделительстрок': case 'lineseparator': return rec.sepGiven || h.str(rec.type === 'ЗаписьДанных' ? '\r\n' : '');
    case 'конвертируемыйразделительстрок': case 'convertiblelinesplitter': return rec.sepGiven ? null : h.str('\n');
    default: return undefined;
  }
};
const BAD_COUNT = 'Недопустимое значение числа';
export const DATA_WRITER = {
  get: (h, rec, l) => dataProps(h, rec, l),
  method(h, rec, l, args) {
    if (l === 'целевойпоток' || l === 'targetstream') return streamView(h, rec.stream);
    if (l === 'закрыть' || l === 'close' || l === 'сброситьбуферы' || l === 'flush') return h.UNDEF;
    const put = (b) => { streamPut(h, rec.stream, b); return h.UNDEF; };
    const enc = (i) => { const e = encOf(args[i]); return e === undefined ? rec.enc : e; };
    if (DATA_INT[l] && args[0] && args[0].k === 'num' && (args[0].v < 0 || !Number.isInteger(args[0].v) || args[0].v >= 2 ** (8 * DATA_INT[l]))) h.fail(DATA_INT[l] === 1 ? 'Значение байта должно быть в дипазоне от 0 до 255' : BAD_COUNT, h.hostNode);
    if (DATA_INT[l]) return put(args[0] && args[0].k === 'num' ? intBytes(args[0].v, DATA_INT[l], hOk(args[1]) ? bigOrder(args[1]) : rec.big) : null);
    switch (l) {
      case 'записатьстроку': case 'writeline': {
        const s = args[0] && h.text(args[0]), e = enc(1), sep = hOk(args[2]) ? hStr(args[2]) : rec.sep;
        return put(s == null || !e || sep == null ? null : binEncode(s + sep, e, false));
      }
      case 'записатьсимволы': case 'writechars': { const s = args[0] && h.text(args[0]), e = enc(1); return put(s == null || !e ? null : binEncode(s, e, false)); }
      case 'записать': case 'write': return put(args[0] && args[0].k === 'rec' ? args[0].bytes || args[0].part || null : null);
      case 'записатьбуфердвоичныхданных': case 'writebinarydatabuffer': {
        const b = args[0] && args[0].buffer ? args[0].bytes : null;
        const from = hOk(args[1]) ? args[1].v : 0, size = hOk(args[2]) ? args[2].v : undefined;
        return put(b ? b.slice(from, size === undefined ? undefined : from + size) : null);
      }
      default: return undefined;
    }
  },
};
export const DATA_READER = {
  get(h, rec, l) {
    const own = dataProps(h, rec, l);
    if (own !== undefined) return own;
    if (l !== 'чтениезавершено' && l !== 'readcompleted') return undefined;
    { const bytes = hRaw(rec.stream, 'bytes'); if (bytes && !bytes.length) return h.bool(true); }
    return rec.state.get('done').k === 'bool' ? rec.state.get('done') : null;
  },
  method(h, rec, l, args) {
    if (l === 'закрыть' || l === 'close') return h.UNDEF;
    const s = rec.stream;
    const bytes = hRaw(s, 'bytes'), pos = hKnown(s, 'pos');
    const enc = (i) => { const e = hStr(args[i]) === '' ? undefined : encOf(args[i]); return e === undefined ? rec.enc : e; };
    const known = bytes && pos !== undefined;
    const lost = () => { hSet(h, s, 'pos', null); hSet(h, rec, 'done', null); return null; };
    if (args[0] && args[0].k === 'num' && (args[0].v < 0 || !Number.isInteger(args[0].v))) h.fail(BAD_COUNT, h.hostNode);
    // short: fewer bytes than asked were left.
    const take = (to, short) => { hSet(h, s, 'pos', hNum(Math.min(to, bytes.length))); if (short) hSet(h, rec, 'done', h.bool(true)); };
    if (DATA_INT[l]) {
      const size = DATA_INT[l];
      if (!known) return lost();
      if (pos + size > bytes.length) { take(pos, true); return h.UNDEF; }
      const part = [...bytes.slice(pos, pos + size)];
      if (!(hOk(args[0]) ? bigOrder(args[0]) : rec.big)) part.reverse();
      take(pos + size);
      const v = part.reduce((x, b) => x * 256n + BigInt(b), 0n);
      return v > BigInt(Number.MAX_SAFE_INTEGER) ? numberIn(String(v)) : h.num(Number(v));
    }
    const result = (part, mark = -1) => { const r = hostRec(h, 'РезультатЧтенияДанных', DATA_RESULT, {}); r.part = part; r.mark = mark; return r; };
    // The marks asked for: a string, a buffer or an array of them; the first place where one of them is.
    const marksOf = () => {
      const e = enc(1), list = args[0] && args[0].k === 'array' ? args[0].items.map((x) => h.force(x)) : [args[0]];
      if (!e || !list[0] || (args[0].k === 'array' && !list.every((x) => hStr(x) != null || x.bytes))) return null;
      const out = list.map((x) => (hStr(x) != null ? binEncode(x.v, e, false) : x.bytes || null));
      if (args[0].k === 'array' && !(out.length && out.every((m) => m && m.length))) h.fail("Недопустимое значение параметра (параметр номер '1')", h.hostNode);
      return out.includes(null) ? null : out;
    };
    const markAt = (marks, from) => {
      for (let i = from; i < bytes.length; i++) { const n = marks.findIndex((m) => m.length && i + m.length <= bytes.length && m.every((b, k) => bytes[i + k] === b)); if (n >= 0) return [i, n]; }
      return null;
    };
    switch (l) {
      case 'прочитатьстроку': case 'readline': {
        const e = enc(0);
        const sep = hOk(args[1]) ? hStr(args[1]) : rec.sep;
        if (!known || !e || sep == null || hOk(args[2])) return lost();
        if (pos >= bytes.length) { take(pos, true); return h.str(''); }
        const text = binDecode(bytes.slice(pos), e);
        if (text == null) return lost();
        // Without a separator given a line ends at CR LF, CR or LF.
        const m = hOk(args[1]) ? null : /\r\n|\r|\n/.exec(text);
        const i = hOk(args[1]) ? (sep ? text.indexOf(sep) : -1) : m ? m.index : -1;
        const end = i < 0 ? text.length : i + (m ? m[0].length : sep.length);
        take(pos + binEncode(text.slice(0, end), e, false).length, i < 0);
        return h.str(i < 0 ? text : text.slice(0, i));
      }
      case 'прочитатьсимволы': case 'readchars': {
        const e = enc(1);
        if (!known || !e || (hOk(args[0]) && args[0].k !== 'num')) return lost();
        const text = binDecode(bytes.slice(pos), e);
        if (text == null) return lost();
        const part = hOk(args[0]) && args[0].v ? text.slice(0, args[0].v) : text;
        take(pos + binEncode(part, e, false).length, !hOk(args[0]) || part.length < args[0].v);
        return h.str(part);
      }
      case 'прочитать': case 'read': case 'прочитатьвбуфердвоичныхданных': case 'readintobinarydatabuffer': {
        if (!known || (hOk(args[0]) && args[0].k !== 'num')) return lost();
        const size = (hOk(args[0]) && args[0].v) || Infinity;
        const part = bytes.slice(pos, size === Infinity ? undefined : pos + size);
        take(pos + part.length, part.length < size);
        return /буфер|buffer/.test(l) ? binBuffer(part) : result(part);
      }
      case 'пропустить': case 'skip': { if (!known || !args[0] || args[0].k !== 'num') return lost(); const n = Math.min(args[0].v, bytes.length - pos); take(pos + n, n < args[0].v); return h.num(n); }
      case 'разделить': case 'split': {
        const marks = known ? marksOf() : null;
        if (!marks) return lost();
        const parts = [];
        let from = pos;
        for (let at; (at = markAt(marks, from)); from = at[0] + marks[at[1]].length) parts.push(result(bytes.slice(from, at[0]), at[1]));
        parts.push(result(bytes.slice(from)));
        take(bytes.length, true);
        return h.array(parts);
      }
      case 'прочитатьдо': case 'readto': case 'пропуститьдо': case 'skipto': {
        const marks = known ? marksOf() : null;
        if (!marks) return lost();
        const at = markAt(marks, pos), part = bytes.slice(pos, at ? at[0] : undefined);
        take(at ? at[0] + marks[at[1]].length : bytes.length, !at);
        return /^(прочитать|read)/.test(l) ? result(part, at ? at[1] : -1) : h.num(at ? at[1] : -1);
      }
      case 'разделитьначастипо': case 'splitinpartsof': {
        if (!known || !args[0] || args[0].k !== 'num') return lost();
        const size = Math.trunc(args[0].v), parts = [];
        if (size < 1) h.fail("Недопустимое значение параметра (параметр номер '1')", h.hostNode);
        for (let i = pos; i < bytes.length; i += size) parts.push(result(bytes.slice(i, i + size)));
        take(bytes.length, true);
        return h.array(parts);
      }
      case 'копироватьв': case 'copyto': {
        const to = args[0] && (args[0].stream || (args[0].host === STREAM ? args[0] : null));
        if (!known || !to || (hOk(args[1]) && args[1].k !== 'num')) return lost();
        const size = hOk(args[1]) ? args[1].v : Infinity, part = bytes.slice(pos, size === Infinity ? undefined : pos + size);
        take(pos + part.length, part.length < size);
        streamPut(h, to, part);
        return h.num(part.length);
      }
      case 'исходныйпоток': case 'sourcestream': return streamView(h, s);
      default: return undefined;
    }
  },
};
const DATA_RESULT = {
  get(h, rec, l) {
    switch (l) {
      case 'размер': case 'size': return h.num(rec.part.length);
      case 'маркернайден': case 'markerfound': return h.bool(rec.mark >= 0);
      case 'индексмаркера': case 'markerindex': return h.num(rec.mark);
      default: return undefined;
    }
  },
  method(h, rec, l) {
    switch (l) {
      case 'получитьдвоичныеданные': case 'getbinarydata': return binData(rec.part.slice());
      case 'получитьбуфердвоичныхданных': case 'getbinarydatabuffer': return binBuffer(rec.part.slice());
      case 'открытьпотокдлячтения': case 'openstreamforread': { const r = streamView(h, newStream(h, rec.part)); r.readOnly = true; return r; }
      default: return undefined;
    }
  },
};
// (Поток | Файл | ДвоичныеДанные, Кодировка, ПорядокБайтов, РазделительСтрок, …)
export function newData(h, args, writer) {
  const x = args[0];
  let stream = x && x.host === STREAM ? x : null;
  if (!stream && x && x.k === 'rec' && x.bytes && !writer) stream = newStream(h, x.bytes);
  if (!stream && hStr(x) != null) {
    const add = writer && args.slice(1).some((a) => a && a.k === 'bool' && a.v);
    const old = writer ? (add ? fsLook(h, x.v) : false) : null;
    const bytes = !writer ? fsRead(h, x.v) : old === null ? null : old && !old.dir ? old.bytes : new Uint8Array(0);
    stream = newStream(h, bytes, x.v);
    if (writer) { fsWrite(h, x.v, bytes); fsEffect(h, 'Записан файл ' + x.v); if (bytes) hSet(h, stream, 'pos', hNum(bytes.length)); }
  }
  if (!stream) return null;
  const rec = hostRec(h, writer ? 'ЗаписьДанных' : 'ЧтениеДанных', writer ? DATA_WRITER : DATA_READER, { done: h.bool(false) });
  const enc = encOf(args[1]);
  rec.stream = stream;
  rec.enc = enc === undefined ? 'utf-8' : enc;
  rec.big = bigOrder(args[2]);
  rec.sep = hOk(args[3]) ? hStr(args[3]) : '\r\n';
  rec.sepGiven = hOk(args[3]) ? args[3] : null;
  rec.encName = !hOk(args[1]) ? h.str('UTF-8') : args[1].k === 'str' ? args[1] : null;
  return rec;
}

// ---------- ZIP ----------
const ZIP_LE = (v, n) => Array.from({ length: n }, (_, i) => Math.floor(v / 256 ** i) & 255);
// The keys of the traditional encryption; walk(bytes, open) — the bytes the other way.
function zipCipher(pass) {
  const mul = Math.imul;
  let a = 0x12345678, b = 0x23456789, c = 0x34567890;
  const turn = (x) => { a = hashCrcStep(a, x); b = (mul(b + (a & 255), 134775813) + 1) | 0; c = hashCrcStep(c, b >>> 24); };
  for (const x of pass) turn(x);
  return (bytes, open) => bytes.map((x) => { const t = (c & 0xffff) | 2, y = x ^ ((mul(t, t ^ 1) >>> 8) & 255); turn(open ? y : x); return y; });
}
const ZIP_AES = { 1: 16, 2: 24, 3: 32 };
function zipAesKeys(pass, salt, size) { const k = hashPbkdf2(pass, salt, 2 * size + 2); return { key: k.slice(0, size), mac: k.slice(size, 2 * size), check: k.slice(2 * size) }; }
// lock: { pass, aes: 0 | 1 | 2 | 3 }. 1C takes random bytes here, these are of the content.
function zipLock(bytes, crc, lock) {
  const seed = hashHmacSha1(lock.pass, bytes);
  if (!lock.aes) return zipCipher(lock.pass)(fsJoin([seed.slice(0, 11), Uint8Array.of(crc >>> 24), bytes]), false);
  const salt = seed.slice(0, ZIP_AES[lock.aes] / 2), k = zipAesKeys(lock.pass, salt, ZIP_AES[lock.aes]), body = hashAesCtr(k.key, bytes);
  return fsJoin([salt, k.check, body, hashHmacSha1(k.mac, body).slice(0, 10)]);
}
// The bytes of an encrypted entry; null — the password is wrong, undefined — not read.
function zipOpen(e, password) {
  const pass = binEncode(password || '', 'utf-8', false), { body, aes, size, crc, check } = e.locked;
  let raw, method = e.locked.method;
  if (aes) {
    const n = ZIP_AES[aes.strength];
    if (!n) return undefined;
    const k = zipAesKeys(pass, body.slice(0, n / 2), n);
    if (k.check[0] !== body[n / 2] || k.check[1] !== body[n / 2 + 1]) return null;
    raw = hashAesCtr(k.key, body.slice(n / 2 + 2, body.length - 10));
    method = aes.method;
  } else {
    raw = zipCipher(pass)(body, true);
    if (raw[11] !== check) return null;
    raw = raw.slice(12);
  }
  const out = method === 0 ? raw : method === 8 ? inflateRaw(raw, size) : undefined;
  // One wrong password of 256 passes the check byte: the sum tells.
  return out && ((aes && aes.version === 2) || hashCrc32(out) === crc) ? out : out === undefined ? undefined : null;
}
// The archive the code writes: entries stored as they are (1C deflates them, the size differs).
function zipMake(files, lock = null, note = '') {
  const comment = binEncode(note, 'utf-8', false);
  const parts = [], central = [];
  let at = 0;
  for (const f of files) {
    const name = binEncode(f.name.replace(/\\/g, '/'), 'utf-8', false);
    const crc = hashCrc32(f.bytes), body = lock ? zipLock(f.bytes, crc, lock) : f.bytes;
    const more = lock && lock.aes ? Uint8Array.from([1, 0x99, 7, 0, 1, 0, 0x41, 0x45, lock.aes, 0, 0]) : new Uint8Array(0);
    const head = [...ZIP_LE(20, 2), ...ZIP_LE(lock ? 0x801 : 0x800, 2), ...ZIP_LE(more.length ? 99 : 0, 2), ...ZIP_LE(0, 2), ...ZIP_LE(0x21, 2), ...ZIP_LE(crc, 4), ...ZIP_LE(body.length, 4), ...ZIP_LE(f.bytes.length, 4), ...ZIP_LE(name.length, 2), ...ZIP_LE(more.length, 2)];
    const local = Uint8Array.from([0x50, 0x4b, 3, 4, ...head, ...name, ...more]);
    central.push(Uint8Array.from([0x50, 0x4b, 1, 2, 20, 0, ...head, ...ZIP_LE(0, 10), ...ZIP_LE(at, 4), ...name, ...more]));
    parts.push(local, body);
    at += local.length + body.length;
  }
  const dir = fsJoin(central);
  return fsJoin([...parts, dir, Uint8Array.from([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...ZIP_LE(files.length, 2), ...ZIP_LE(files.length, 2), ...ZIP_LE(dir.length, 4), ...ZIP_LE(at, 4), ...ZIP_LE(comment.length, 2), ...comment])]);
}
// The entries of an archive: null — no archive, an encrypted one or one packed another way.
function zipRead(b) {
  const u = (i, n) => { let v = 0; for (let k = n - 1; k >= 0; k--) v = v * 256 + b[i + k]; return v; };
  let e = b.length - 22;
  while (e >= 0 && u(e, 4) !== 0x06054b50) e--;
  if (e < 0) return null;
  const out = [];
  let at = u(e + 16, 4);
  for (let i = 0; i < u(e + 10, 2); i++) {
    if (u(at, 4) !== 0x02014b50) return null;
    const flags = u(at + 8, 2), method = u(at + 10, 2), packed = u(at + 20, 4), size = u(at + 24, 4), nl = u(at + 28, 2), local = u(at + 42, 4);
    const raw = b.slice(at + 46, at + 46 + nl);
    const name = binDecode(raw, flags & 0x800 ? 'utf-8' : 'ibm866');
    const from = local + 30 + u(local + 26, 2) + u(local + 28, 2);
    const body = b.slice(from, from + packed);
    const bytes = flags & 1 ? null : method === 0 ? body : method === 8 ? inflateRaw(body, size) : null;
    if (name == null || (!bytes && !(flags & 1))) return null;
    let locked = null;
    if (flags & 1) {
      let aes = null;
      for (let x = at + 46 + nl, end = x + u(at + 30, 2); x + 4 <= end; x += 4 + u(x + 2, 2)) if (u(x, 2) === 0x9901) aes = { version: u(x + 4, 2), strength: b[x + 8], method: u(x + 9, 2) };
      if (flags & 64 || (method === 99 && !aes)) return null;
      locked = { body, aes, size, method, crc: u(at + 16, 4), check: flags & 8 ? b[at + 13] : b[at + 19] };
    }
    if (!name.endsWith('/')) out.push({ name: name.replace(/\//g, '\\'), bytes, packed, size, locked });
    at += 46 + nl + u(at + 30, 2) + u(at + 32, 2);
  }
  return out;
}
// RFC 1951.
export function inflateRaw(b, size) {
  const out = new Uint8Array(size);
  let at = 0, bit = 0, n = 0;
  const bits = (k) => { let v = 0; for (let i = 0; i < k; i++) { v |= ((b[at] >> bit) & 1) << i; if (++bit === 8) { bit = 0; at++; } } return v; };
  const tree = (lens) => {
    const count = new Array(16).fill(0), next = new Array(16).fill(0);
    for (const l of lens) if (l) count[l]++;
    for (let i = 1, code = 0; i < 16; i++) { code = (code + (i > 1 ? count[i - 1] : 0)) << 1; next[i] = code; }
    const map = new Map();
    lens.forEach((l, s) => { if (l) map.set(l * 65536 + next[l]++, s); });
    return map;
  };
  const symbol = (t) => { let code = 0; for (let l = 1; l < 16; l++) { code = (code << 1) | bits(1); const s = t.get(l * 65536 + code); if (s !== undefined) return s; } return -1; };
  const LEN = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const DIST = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  for (let last = 0; !last;) {
    if (at >= b.length) return null;
    last = bits(1);
    const kind = bits(2);
    if (kind === 0) {
      if (bit) { bit = 0; at++; }
      const len = b[at] | (b[at + 1] << 8);
      at += 4;
      out.set(b.slice(at, at + len), n);
      at += len; n += len;
      continue;
    }
    if (kind === 3) return null;
    let lit, dist;
    if (kind === 1) {
      lit = tree(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)));
      dist = tree(new Array(30).fill(5));
    } else {
      const hl = bits(5) + 257, hd = bits(5) + 1, hc = bits(4) + 4;
      const order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
      const cl = new Array(19).fill(0);
      for (let i = 0; i < hc; i++) cl[order[i]] = bits(3);
      const ct = tree(cl);
      const lens = [];
      while (lens.length < hl + hd) {
        const s = symbol(ct);
        if (s < 0) return null;
        if (s < 16) lens.push(s);
        else { const v = s === 16 ? lens[lens.length - 1] : 0; for (let r = s === 16 ? bits(2) + 3 : s === 17 ? bits(3) + 3 : bits(7) + 11; r > 0; r--) lens.push(v); }
      }
      lit = tree(lens.slice(0, hl));
      dist = tree(lens.slice(hl));
    }
    for (;;) {
      const s = symbol(lit);
      if (s < 0 || (s > 256 && s > 285)) return null;
      if (s === 256) break;
      if (s < 256) { out[n++] = s; continue; }
      const k = s - 257;
      const len = LEN[k] + bits(k < 8 || k === 28 ? 0 : (k >> 2) - 1);
      const d = symbol(dist);
      if (d < 0 || d > 29) return null;
      const back = DIST[d] + bits(d < 4 ? 0 : (d >> 1) - 1);
      if (back > n) return null;
      for (let i = 0; i < len; i++, n++) out[n] = out[n - back];
    }
  }
  return n === size ? out : null;
}

export const ZIP_WRITER = {
  open(h, rec, args) { rec.path = hStr(args[0]); rec.stream = args[0] && args[0].host === STREAM ? args[0] : null; const pass = hStr(args[1]); rec.lock = null; rec.note = (!rec.archive && hStr(args[2])) || '';
    rec.locked = args.slice(1, rec.archive ? 8 : 2).some(hOk) && pass !== '';
    if (!rec.archive && pass) {
      const way = hOk(args[5]) ? String(args[5].text || '').replace(/^.*\./, '').toUpperCase() : 'ZIP20', aes = { ZIP20: 0, AES128: 1, AES192: 2, AES256: 3 }[way];
      if (aes !== undefined) { rec.locked = false; rec.lock = { pass: binEncode(pass, 'utf-8', false), aes }; }
    }
    hSet(h, rec, 'files', hostRaw([])); },
  method(h, rec, l, args) {
    if (l === 'открыть' || l === 'open') { ZIP_WRITER.open(h, rec, args); return h.UNDEF; }
    const files = hRaw(rec, 'files');
    if (l === 'добавить' || l === 'add') {
      const p = hStr(args[0]);
      if (p == null || !files) { hSet(h, rec, 'files', null); return h.UNDEF; }
      const mode = hOk(args[1]) ? args[1].text || '' : '';
      const deep = hOk(args[2]) && /Рекурсивно$|ProcessRecursively$/i.test(args[2].text || '') && !/Не/.test((args[2].text || '').replace(/^.*\./, ''));
      const base = fsDir(p);
      let found;
      if (/[*?]/.test(fsName(p))) {
        const mask = fsMask(fsName(p).replace(/^\*\.\*$/, '*'));
        if (!fsBox(h).closed && !fsUnder(h, base).length) { fsAsk(h, p); found = null; } else found = fsUnder(h, base).filter((f) => !f.dir && mask.test(fsName(f.path)) && (deep || fsKey(fsDir(f.path)) === fsKey(base)));
        if (found && found.some((f) => !f.bytes)) found = null;
      } else { const b = fsRead(h, p); found = b && [{ path: fsPath(p), bytes: b }]; }
      const flat = /НеСохранять|DontStore/i.test(mode);
      const full = /Полный|StoreFullPath/i.test(mode);
      hSet(h, rec, 'files', found ? hostRaw([...files, ...found.map((f) => ({ name: flat ? fsName(f.path) : full ? f.path.replace(/^[A-Za-z]:\\/, '') : f.path.slice(base ? base.length + 1 : 0), bytes: f.bytes }))]) : null);
      return h.UNDEF;
    }
    if (l === 'записать' || l === 'write') { const zip = files && !rec.locked ? zipMake(files, rec.lock, rec.note) : null; if (rec.path != null) writeDataFile(h, rec.path, zip); else if (rec.stream) streamPut(h, rec.stream, zip); return h.UNDEF; }
    if (l === 'получитьдвоичныеданные' || l === 'getbinarydata') return files && !rec.locked && !args.some(hOk) ? binData(zipMake(files, rec.lock, rec.note)) : null;
    return undefined;
  },
};
const ZIP_ENTRY = {
  get(h, rec, l) {
    const e = rec.entry;
    const name = fsName(e.name), dot = name.lastIndexOf('.');
    switch (l) {
      case 'имя': case 'name': return h.str(name);
      case 'полноеимя': case 'fullname': return h.str(e.name);
      case 'исходноеполноеимя': case 'originalfullname': return h.str(e.name);
      case 'путь': case 'path': return h.str(fsDir(e.name) ? fsDir(e.name) + '\\' : '');
      case 'расширение': case 'extension': return h.str(dot < 0 ? '' : name.slice(dot + 1));
      case 'имябезрасширения': case 'basename': return h.str(dot < 0 ? name : name.slice(0, dot));
      case 'размернесжатого': case 'uncompressedsize': return h.num(e.size ?? e.bytes.length);
      case 'зашифрован': case 'encrypted': return h.bool(!!e.locked);
      default: return undefined;
    }
  },
  method(h, rec, l) {
    const dir = /[\\/]$/.test(rec.entry.name);
    if (l === 'этофайл' || l === 'isfile') return h.bool(!dir);
    if (l === 'этокаталог' || l === 'isdirectory') return h.bool(dir);
    return undefined;
  },
};
const ZIP_ENTRIES = {
  items: (h, rec) => rec.entries,
  method(h, rec, l, args) {
    if (l === 'количество' || l === 'count') return h.num(rec.entries.length);
    if (l === 'найти' || l === 'find') { const n = hStr(args[0]); return n == null ? null : rec.entries.find((e) => fsName(e.entry.name).toLowerCase() === n.toLowerCase()) || h.UNDEF; }
    if (l === 'получить' || l === 'get') return args[0] && args[0].k === 'num' ? rec.entries[args[0].v] || null : null;
    return undefined;
  },
};
export const ZIP_READER = {
  open(h, rec, args) {
    const bytes = hStr(args[0]) != null ? fsRead(h, args[0].v) : hOk(args[0]) ? streamBytes(h, args[0]) : null;
    const list = bytes ? zipRead(bytes) : null;
    // The comment of the end record.
    let e = list ? bytes.length - 22 : -1;
    while (e >= 0 && !(bytes[e] === 0x50 && bytes[e + 1] === 0x4b && bytes[e + 2] === 5 && bytes[e + 3] === 6)) e--;
    rec.note = e < 0 ? null : binDecode(bytes.slice(e + 22), 'utf-8');
    if (rec.archive && hOk(args[2])) rec.asked = true;
    rec.pass = hOk(args[1]) ? hStr(args[1]) : '';
    rec.files = list && hostRec(h, rec.archive ? 'ЭлементыФайлаАрхива' : 'ЭлементыZipФайла', ZIP_ENTRIES, {});
    if (list) rec.files.entries = list.map((entry) => { const r = hostRec(h, rec.archive ? 'ЭлементФайлаАрхива' : 'ЭлементZipФайла', ZIP_ENTRY, {}); r.entry = entry; return r; });
  },
  get(h, rec, l) {
    if (l === 'элементы' || l === 'items') return rec.files || null;
    return (l === 'комментарий' || l === 'comment') && rec.note != null ? h.str(rec.note) : undefined;
  },
  method(h, rec, l, args) {
    if (l === 'открыть' || l === 'open') { ZIP_READER.open(h, rec, args); return h.UNDEF; }
    if (l === 'закрыть' || l === 'close') return h.UNDEF;
    if (rec.archive) {
      if (l === 'извлечьвдвоичныеданные' || l === 'extracttobinarydata') return args[0] && args[0].entry && args[0].entry.bytes ? binData(args[0].entry.bytes.slice()) : null;
      if (l === 'установитьпараметры' || l === 'setparameters') { rec.asked = true; return h.UNDEF; }
      if (l === 'получитьпараметры' || l === 'getparameters') {
        if (rec.asked) return null;
        const p = h.newRec('ПараметрыЧтенияФайлаАрхива');
        p.exactType = true;
        for (const n of ['кодировкаименфайлов', 'filenamesencoding']) p.props.set(n, { k: 'enum', text: 'КодировкаИменФайловВФайлеАрхива.Авто' });
        return p;
      }
    }
    const one = l === 'извлечь' || l === 'extract';
    if (!one && l !== 'извлечьвсе' && l !== 'extractall') return undefined;
    const dir = hStr(args[one ? 1 : 0]), mode = args[one ? 2 : 1];
    const list = !rec.files ? null : one ? (args[0] && args[0].entry ? [args[0].entry] : null) : rec.files.entries.map((e) => e.entry);
    // An archive not known: the folder may hold anything now.
    if (dir != null && !list) hSet(h, fsBox(h).rec, fsKey(fsPath(dir)), null);
    if (dir == null || !list) return null;
    const flat = hOk(mode) && /НеВосстанавливать|DontRestore/i.test(mode.text || '');
    const pass = one && hOk(args[3]) ? hStr(args[3]) : rec.pass;
    for (const e of list) {
      const bytes = !e.locked ? e.bytes : pass == null || rec.archive ? undefined : zipOpen(e, pass);
      if (bytes === null) h.fail('Некорректный пароль: ' + e.name, h.hostNode);
      fsWrite(h, fsPath(dir) + '\\' + (flat ? fsName(e.name) : e.name), bytes || null);
    }
    fsEffect(h, 'Извлечены файлы в ' + dir);
    return h.UNDEF;
  },
};
// archive: ЗаписьФайлаАрхива and ЧтениеФайлаАрхива (8.5): the same over ZIP, another format is not read.
export function newZip(h, args, writer, archive) {
  const host = writer ? ZIP_WRITER : ZIP_READER;
  const rec = hostRec(h, (writer ? 'Запись' : 'Чтение') + (archive ? 'ФайлаАрхива' : 'ZipФайла'), host, writer ? { files: hostRaw([]) } : {});
  rec.archive = !!archive;
  if (hOk(args[0])) host.open(h, rec, args);
  return rec;
}

// ---------- HTTP ----------
const HTTP_VERBS = { 'получить': 'GET', get: 'GET', 'записать': 'PUT', put: 'PUT', 'отправитьдляобработки': 'POST', post: 'POST', 'удалить': 'DELETE', delete: 'DELETE', 'изменить': 'PATCH', patch: 'PATCH', 'получитьзаголовки': 'HEAD', head: 'HEAD' };
const HTTP_BODY = {
  // Получить and Установить of a body: rec.state.body (raw bytes or null for none).
  method(h, rec, l, args) {
    const get = /^(получитьтелокак|getbodyas|получитьимяфайлатела|getbodyfilename)/.test(l);
    const body = hRaw(rec, 'body');
    if (get) {
      if (body === undefined) return null;
      if (/имяфайла|filename/.test(l)) return rec.bodyFile != null ? h.str(rec.bodyFile) : h.UNDEF;
      if (body === null) return h.UNDEF;
      if (/строк|string/.test(l)) {
        const enc = encOf(args[0]);
        const type = rec.headers && [...rec.headers.map.values()].find((f) => /^content-type$/i.test(f.name));
        const said = type && type.value.k === 'str' ? /charset=["']?([\w-]+)/i.exec(type.value.v) : null;
        const t = enc === null ? null : binDecode(body, enc || (said && binEncoding({ k: 'str', v: said[1] })) || 'utf-8');
        return t == null ? null : h.str(t);
      }
      if (/поток|stream/.test(l)) return newStream(h, body);
      return binData(body.slice());
    }
    if (rec.type !== 'HTTPЗапрос' && rec.type !== 'HTTPОтвет' && rec.type !== 'HTTPСервисОтвет') return undefined;
    const set = (b) => { hSet(h, rec, 'body', b ? hostRaw(b) : null); return h.UNDEF; };
    switch (l) {
      case 'установитьтелоизстроки': case 'setbodyfromstring': { const s = hStr(args[0]), e = encOf(args[1]); return set(s == null || e === null ? null : binEncode(s, e || 'utf-8', hOk(args[2]) && /\.(Использовать|Use)$/i.test(args[2].text || ''))); }
      case 'установитьтелоиздвоичныхданных': case 'setbodyfrombinarydata': return set(args[0] && args[0].bytes && !args[0].buffer ? args[0].bytes : null);
      case 'установитьимяфайлатела': case 'setbodyfilename': { const p = hStr(args[0]); if (p == null) return set(null); const b = fsRead(h, p); rec.bodyFile = p; return set(b); }
      default: return undefined;
    }
  },
};
export const HTTP_REQUEST = {
  get(h, rec, l) { return (l === 'заголовки' || l === 'headers') && !rec.props.has(l) ? rec.headers : undefined; },
  set(h, rec, l, value) { if (l !== 'заголовки' && l !== 'headers') return false; if (value.k === 'struct') rec.headers = value; return true; },
  method: HTTP_BODY.method,
};
export function newHttpRequest(h, args, type) {
  const rec = hostRec(h, type || 'HTTPЗапрос', HTTP_REQUEST, { body: hostRaw(null) });
  if (type) {
    // HTTPСервисОтвет(Код, Причина, Заголовки)
    rec.props.set('кодсостояния', args[0] || h.num(200));
    rec.props.set('statuscode', args[0] || h.num(200));
    rec.props.set('причина', hOk(args[1]) ? args[1] : h.str(''));
    rec.headers = args[2] && args[2].k === 'struct' ? args[2] : h.structOf([], true);
    return rec;
  }
  rec.props.set('адресресурса', hOk(args[0]) ? args[0] : h.str(''));
  rec.headers = args[1] && args[1].k === 'struct' ? args[1] : h.structOf([], true);
  return rec;
}
// The response a mock describes for «МЕТОД адрес»: { status, headers, body }, a text, an object, { error }.
function httpMock(h, verb, url) {
  const all = h.mocks.http || {};
  const norm = (s) => s.trim().replace(/:(80|443)(?=\/|$)/, '').toLowerCase();
  const wanted = [norm(verb + ' ' + url), norm(url)];
  for (const [key, value] of Object.entries(all)) if (wanted.includes(norm(key))) return { value };
  for (const [key, value] of Object.entries(all)) if (key.includes('*') && wanted.some((w) => fsMaskHttp(norm(key)).test(w))) return { value };
  return null;
}
const fsMaskHttp = (m) => new RegExp('^' + m.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
export const HTTP_CONNECTION = {
  get(h, rec, l) {
    const a = rec.given;
    switch (l) {
      case 'сервер': case 'host': return a[0];
      case 'порт': case 'port': return hOk(a[1]) ? a[1] : h.num(hOk(a[6]) ? 443 : 80);
      case 'пользователь': case 'user': return hOk(a[2]) ? a[2] : h.str('');
      case 'пароль': case 'password': return hOk(a[3]) ? a[3] : h.str('');
      case 'таймаут': case 'timeout': return hOk(a[5]) ? a[5] : h.num(0);
      case 'защищенноесоединение': case 'secureconnection': return hOk(a[6]) ? a[6] : h.UNDEF;
      case 'защищенное': case 'issecure': return h.bool(hOk(a[6]));
      case 'прокси': case 'proxy': return hOk(a[4]) ? a[4] : (rec.proxy ||= newProxy(h, []));
      case 'использоватьаутентификациюос': case 'useosauthentication': return hOk(a[7]) ? a[7] : h.bool(false);
      default: return undefined;
    }
  },
  method(h, rec, l, args) {
    let verb = HTTP_VERBS[l];
    let rest = args;
    if (l === 'вызватьhttpметод' || l === 'callhttpmethod') { verb = hStr(args[0]) && args[0].v.toUpperCase(); rest = args.slice(1); if (!verb) return null; }
    if (!verb) return undefined;
    // Получить(HTTPЗапрос | АдресРесурса, ИмяФайла)
    const req = rest[0];
    const res = hStr(req) != null ? req.v : req && req.host === HTTP_REQUEST ? hStr(h.force(req.props.get('адресресурса') || req.props.get('resourceaddress') || h.UNDEF)) : null;
    const host = hStr(rec.given[0]);
    if (res == null || host == null) return null;
    const port = hOk(rec.given[1]) ? rec.given[1].v : null;
    const secure = hOk(rec.given[6]);
    const url = (secure ? 'https://' : 'http://') + host.replace(/^https?:\/\//i, '') + (port && port !== (secure ? 443 : 80) ? ':' + port : '') + (res.startsWith('/') ? '' : '/') + res;
    const body = req.host === HTTP_REQUEST ? hRaw(req, 'body') : null;
    const sent = body && body.length ? binDecode(body, 'utf-8') : null;
    h.action('http', verb + ' ' + url + (sent != null ? '\n' + sent : ''), h.hostNode);
    const found = httpMock(h, verb, url);
    if (!found) { h.gap('http', verb + ' ' + url); return null; }
    let m = found.value;
    if (m && typeof m === 'object' && m.error) h.fail(m.error === true ? 'Ошибка работы с Интернет:  Не могу установить соединение' : String(m.error), h.hostNode);
    if (!(m && typeof m === 'object' && !Array.isArray(m) && ('status' in m || 'headers' in m || 'body' in m))) m = { body: m };
    const out = hostRec(h, 'HTTPОтвет', HTTP_REQUEST, { body: hostRaw(m.body == null ? new Uint8Array(0) : mockBytes(h, m.body)) });
    out.props.set('кодсостояния', h.num(m.status || 200));
    out.props.set('statuscode', h.num(m.status || 200));
    out.headers = h.structOf(Object.entries(m.headers || {}).map(([k, v]) => [h.str(k), h.str(String(v))]), true);
    const file = hStr(rest[1]);
    if (file != null) { writeDataFile(h, file, hRaw(out, 'body')); out.bodyFile = file; }
    return out;
  },
};
export function newHttpConnection(h, args) { const rec = hostRec(h, 'HTTPСоединение', HTTP_CONNECTION, {}); rec.given = args; return rec; }
