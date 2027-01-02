// The objects with a state the interpreter makes by Новый, the global objects and functions
// of files, and the side of the interpreter they work through (hostEnv).
import { canonRef } from './mocks.mjs';
import { xdtoFactory, xmlExpandedName } from './bsl-xdto.mjs';
import { JOBS } from './bsl-jobs.mjs';
import { dcsNew } from './bsl-dcs.mjs';
import { hostRec, hostRaw, hRaw, hSet, hStr, hOk } from './bsl-host.mjs';
import { xmlReader, DOM_BUILDER, DOM_WRITER, domResolver, newDomDocument, XDTO_SERIALIZER } from './bsl-xml.mjs';
import { newDomFilter, newDomWalk, newDomReader, newDomNodeWriter, newHtmlReader, newHtmlWriter, newHtmlDocument, newXslTransform, newCanonicalizer } from './bsl-dom.mjs';
import { newDataLock, newCompareValues, newProxy, newRandomNumbers, newRandomPasswords, newSecureConnection, newSharpMoment } from './bsl-items.mjs';
import { newGantt } from './bsl-gantt.mjs';
import { newFormattedDocument } from './bsl-formatted-doc.mjs';
import { newQueryBuilder, newSourceDescription } from './bsl-query-builder.mjs';
import { HASHES, hashCrc32 } from './bsl-hash.mjs';
import { binData, binBase64, binFromBase64, binEncode, binEncoding } from './bsl-binary.mjs';
import { FILE_FUNCTIONS, FILE_STREAMS, newFile, newTextReader, newTextWriter, newStream, openFileStream, newData, newZip, newHttpConnection, newHttpRequest, fileTextOf, streamTextOf, textOfFile, writeTextFile, writeDataFile, readDataFile, streamPut } from './bsl-files.mjs';
import { newTabDoc } from './bsl-tabdoc.mjs';
import { newPeriod, newStart } from './bsl-period.mjs';
import { PLATFORM_FUNCTIONS } from './bsl-platform.mjs';
import { internString, internValue } from './bsl-intern.mjs';

// a — the interpreter; lib — its makers of values (str, num, bool, UNDEF, textOf, formatOf, …).
export function hostEnv(a, lib) {
  const h = {
    ...lib,
    a,
    hostNode: null,
    fs: null,
    get mocks() { return a.mocks; },
    newRec: (type) => a.newRec(type, type),
    bornBox: (box) => a.bornBox(box),
    jset: (box, key, value) => a.jset(box, key, value, 'host'),
    jdelete: (box, key) => a.jdelete(box, key, 'host'),
    force: (v) => a.force(v),
    fail: (text, node) => a.fail(text, node),
    action: (kind, text, node) => a.action(kind, text, node),
    member: (v, name) => a.force(a.getMember(v, name, name.toLowerCase(), h.hostNode)),
    // Inside a branch of an unknown condition: what is changed in place cannot be put back.
    forked: () => a.cond.length > 0,
    // What the mocks lack: a file, a response.
    gap(kind, name) { (a.queryGaps ||= new Map()).set(kind + ':' + name.toLowerCase(), { kind, name }); },
    now: () => a.mocks.now || null,
    tempValue: (address) => (a.tempStorage && a.tempStorage.get(address)) || null,
    runJob: (name, values) => a.runJob(name, values, h.hostNode),
    array: (items) => ({ k: 'array', items, conds: items.map(() => null) }),
    binary: (bytes) => binData(bytes),
    base64: (bytes) => binBase64(bytes, false),
    fromBase64: (t) => { const r = binFromBase64(t); return r && !r.broken ? binData(r.bytes) : null; },
    hostText: (arg, enc, kind) => fileTextOf(h, arg, kind || enc),
    hostStreamText: (arg, enc) => streamTextOf(h, arg, enc),
    writeFile: (path, bytes) => writeDataFile(h, path, bytes),
    readFile: (path) => readDataFile(h, path),
    streamPut: (stream, bytes) => streamPut(h, stream, bytes),
    streamOf: (bytes) => { const s = newStream(h, bytes); s.type = s.shown = 'Поток'; s.readOnly = true; return s; },
    // A text file or a stream of ТекстовыйДокумент: enc — the argument given or null.
    readText: (x, enc) => { const e = hOk(enc) ? binEncoding(enc) : undefined; return e === null ? null : hStr(x) != null ? textOfFile(h, x.v, e) : streamTextOf(h, x, e || 'windows-1251'); },
    writeText: (path, text, enc) => { const e = hOk(enc) ? binEncoding(enc) : 'utf-8'; writeTextFile(h, path, e ? text : null, e || 'utf-8'); },
  };
  return h;
}

const HASH_OBJECT = {
  get(h, rec, l) {
    if (l === 'хешфункция' || l === 'hashfunction') return rec.fn;
    if (l !== 'хешсумма' && l !== 'hashsum') return undefined;
    const data = hRaw(rec, 'data');
    const name = rec.fn && rec.fn.k === 'enum' ? rec.fn.text.replace(/^.*\./, '').toLowerCase() : '';
    if (!data || (name !== 'crc32' && !HASHES[name])) return null;
    return name === 'crc32' ? h.num(hashCrc32(data)) : binData(HASHES[name](data));
  },
  method(h, rec, l, args) {
    const file = l === 'добавитьфайл' || l === 'appendfile';
    if (!file && l !== 'добавить' && l !== 'append') return undefined;
    const x = args[0];
    if (!file && x && (['num', 'bool', 'date', 'undef', 'null', 'array', 'struct'].includes(x.k) || x.buffer)) h.fail("Несоответствие типов (параметр номер '1')", h.hostNode);
    const data = hRaw(rec, 'data');
    let more = file ? h.fileBytes(x) : x && x.k === 'str' ? binEncode(x.v, 'utf-8', false) : x && x.bytes ? x.bytes : null;
    if (more && data) { const all = new Uint8Array(data.length + more.length); all.set(data); all.set(more, data.length); more = all; }
    hSet(h, rec, 'data', data && more ? hostRaw(more) : null);
    return h.UNDEF;
  },
};
// МоментВремени(Дата, Ссылка): moment — what a query reads of it. Граница(Значение, ВидГраницы): edge.
const MOMENT = {
  get(h, rec, l) {
    if (l === 'дата' || l === 'date') return rec.moment.date;
    return l === 'ссылка' || l === 'ref' ? rec.moment.ref : undefined;
  },
  method(h, rec, l, args) {
    if (l !== 'сравнить' && l !== 'compare') return undefined;
    const a = rec.moment, b = args[0] && args[0].moment;
    if (!b || a.date.k !== 'date' || b.date.k !== 'date') return null;
    if (a.date.v !== b.date.v) return h.num(a.date.v < b.date.v ? -1 : 1);
    if (a.ref.k !== 'mdenum' || b.ref.k !== 'mdenum') return a.ref.k === 'undef' && b.ref.k === 'undef' ? h.num(0) : null;
    // Documents of one second: their order is the base's.
    return canonRef(a.ref.text) === canonRef(b.ref.text) ? h.num(0) : null;
  },
};
export function newMoment(h, date, ref) {
  const r = hostRec(h, 'МоментВремени', MOMENT, {});
  r.moment = { date, ref };
  r.shown = date.k === 'date' && ref.k === 'undef' ? h.text(date) : null;
  return r;
}
const EDGE = {
  get(h, rec, l) {
    if (l === 'значение' || l === 'value') return rec.edge.value;
    return l === 'видграницы' || l === 'boundarytype' ? { k: 'enum', text: 'ВидГраницы.' + (rec.edge.shut ? 'Исключая' : 'Включая') } : undefined;
  },
};

const HOST_NEW = (() => {
  const made = {};
  const def = (names, fn) => { for (const n of names.split(' ')) made[n] = fn; };
  def('моментвремени pointintime', (h, a) => (a[0] && (a[0].k === 'date' || a[0].k === 'undef') && (!a[1] || a[1].omitted || a[1].k === 'mdenum' || a[1].k === 'undef') ? newMoment(h, a[0], a[1] && !a[1].omitted ? a[1] : h.UNDEF) : null));
  def('граница boundary', (h, a) => {
    const kind = hOk(a[1]) ? /\.(Включая|Including|Исключая|Excluding)$/i.exec(a[1].text || '') : ['', 'Включая'];
    if (!kind || !a[0]) return null;
    const r = hostRec(h, 'Граница', EDGE, {});
    r.edge = { value: a[0], shut: /^(Исключая|Excluding)$/i.test(kind[1]) };
    return r;
  });
  def('стандартныйпериод standardperiod', (h, a) => newPeriod(h, a));
  def('стандартнаядатаначала standardbeginningdate', (h, a) => newStart(h, a));
  def('чтениеxml xmlreader', (h) => xmlReader(h));
  def('построительdom dombuilder', (h) => hostRec(h, 'ПостроительDOM', DOM_BUILDER, {}));
  def('записьdom domwriter', (h) => hostRec(h, 'ЗаписьDOM', DOM_WRITER, {}));
  def('документdom domdocument', (h, a) => (a.length ? null : newDomDocument(h)));
  def('фильтрузловdom domnodefilter', (h, a) => newDomFilter(h, a));
  def('обходдереваdom domtreewalker', (h, a) => newDomWalk(h, a, true));
  def('итераторузловdom domnodeiterator', (h, a) => newDomWalk(h, a, false));
  def('чтениеузловdom domnodereader', (h) => newDomReader(h));
  def('записьузловdom domnodewriter', (h) => newDomNodeWriter(h));
  def('чтениеhtml htmlreader', (h) => newHtmlReader(h));
  def('записьhtml htmlwriter', (h) => newHtmlWriter(h));
  def('документhtml htmldocument', (h, a) => newHtmlDocument(h, a));
  def('преобразованиеxsl xsltransform', (h) => newXslTransform(h));
  def('преобразованиекканоническомуxml conversiontocanonicalxml', (h) => newCanonicalizer(h));
  def('разыменовательпространствименdom domnamespaceresolver', (h, a) => domResolver(h, a));
  def('расширенноеимяxml xmlexpandedname', (h, a) => xmlExpandedName(h, a));
  def('хешированиеданных datahashing', (h, a) => { const r = hostRec(h, 'ХешированиеДанных', HASH_OBJECT, { data: hostRaw(new Uint8Array(0)) }); r.fn = a[0]; return r; });
  def('блокировкаданных datalock', (h) => newDataLock(h));
  def('сравнениезначений comparevalues', (h) => newCompareValues(h));
  def('интернетпрокси internetproxy', (h, a) => newProxy(h, a));
  def('генераторслучайныхчисел randomnumbergenerator', (h, a) => newRandomNumbers(h, a));
  def('генераторслучайныхпаролей randompasswordgenerator', (h) => newRandomPasswords(h));
  def('защищенноесоединениеopenssl opensslsecureconnection', (h, a) => newSecureConnection(h, a));
  def('моментвременисуточнениемпериода', (h, a) => newSharpMoment(h, a));
  def('файловыйпоток filestream', (h, a) => openFileStream(h, a));
  def('файл file', (h, a) => { if (hOk(a[0]) && hStr(a[0]) == null) { const r = newFile(h, null); return r; } return newFile(h, hStr(a[0]) || ''); });
  def('чтениетекста textreader', (h, a) => newTextReader(h, a));
  def('записьтекста textwriter', (h, a) => newTextWriter(h, a));
  def('потоквпамяти memorystream', (h, a) => { const r = newStream(h, a[0] && a[0].buffer && a[0].bytes ? a[0].bytes.slice() : !a[0] || a[0].k === 'num' || a[0].k === 'undef' ? new Uint8Array(0) : null); return r; });
  def('записьданных datawriter', (h, a) => newData(h, a, true));
  def('чтениеданных datareader', (h, a) => newData(h, a, false));
  def('записьzipфайла zipfilewriter', (h, a) => newZip(h, a, true));
  def('чтениеzipфайла zipfilereader', (h, a) => newZip(h, a, false));
  def('записьфайлаархива archivefilewriter', (h, a) => newZip(h, a, true, true));
  def('чтениефайлаархива archivefilereader', (h, a) => newZip(h, a, false, true));
  def('httpсоединение httpconnection', (h, a) => newHttpConnection(h, a));
  def('httpзапрос httprequest', (h, a) => newHttpRequest(h, a));
  def('httpсервисответ httpserviceresponse', (h, a) => newHttpRequest(h, a, 'HTTPСервисОтвет'));
  def('табличныйдокумент spreadsheetdocument', (h) => newTabDoc(h));
  def('построительзапроса querybuilder', (h, a) => newQueryBuilder(h, a));
  def('форматированныйдокумент formatteddocument', (h) => newFormattedDocument(h));
  def('диаграммаганта ganttchart', (h) => newGantt(h));
  def('построительотчета reportbuilder', (h, a) => newQueryBuilder(h, a, true));
  def('описаниеисточникаданных datasourcedescription', (h, a) => newSourceDescription(h, a));
  // ДвоичныеДанные(ИмяФайла)
  def('двоичныеданные binarydata', (h, a) => { const b = h.fileBytes(a[0]); return b ? binData(b.slice()) : null; });
  return made;
})();
// Новый Тип(args): the object, null (not known) or undefined (not one of these).
export function hostNew(h, ltype, args, node) {
  const fn = Object.hasOwn(HOST_NEW, ltype) ? HOST_NEW[ltype] : null;
  h.hostNode = node;
  // Data composition is computed where a value is, not when a form opens.
  if (!fn) return h.a.options.computing ? dcsNew(h, ltype, args) : undefined;
  return fn(h, args);
}

// ОбработкаСтрокиXML (8.5): the global function of the same name.
const XML_STRINGS = {
  method(h, rec, l, args) {
    const find = l === 'найтинедопустимыесимволыxml' || l === 'finddisallowedxmlcharacters';
    if (!find && l !== 'удалитьнедопустимыесимволыxml' && l !== 'deletedisallowedxmlcharacters') return undefined;
    if (!args.length) h.fail('Недостаточно фактических параметров', h.hostNode);
    const r = PLATFORM_FUNCTIONS[find ? 'найтинедопустимыесимволыxml' : 'удалитьнедопустимыесимволыxml'](args);
    if (r && r.k === 'error') h.fail(r.text, h.hostNode);
    return r && r.k === (find ? 'num' : 'str') ? r : null;
  },
};
const HOST_GLOBAL = { 'обработкастрокиxml': ['МенеджерОбработкиСтрокиXML', XML_STRINGS], xmlstringprocessing: ['МенеджерОбработкиСтрокиXML', XML_STRINGS], 'сериализаторxdto': ['СериализаторXDTO', XDTO_SERIALIZER], xdtoserializer: ['СериализаторXDTO', XDTO_SERIALIZER], 'файловыепотоки': ['МенеджерФайловыхПотоков', FILE_STREAMS], filestreams: ['МенеджерФайловыхПотоков', FILE_STREAMS] };
const JOBS_NAMES = new Set(['фоновыезадания', 'backgroundjobs']);
// Фоновые задания are run where a value is computed and in the check of the code; not when a form opens.
export function hostGlobal(h, l) { if (JOBS_NAMES.has(l)) return h.a.options.computing || h.a.options.checking ? (h.jobsManager ||= hostRec(h, 'МенеджерФоновыхЗаданий', JOBS, {})) : null; if (l === 'фабрикаxdto' || l === 'xdtofactory') return xdtoFactory(h); const g = Object.hasOwn(HOST_GLOBAL, l) ? HOST_GLOBAL[l] : null; return g ? hostRec(h, g[0], g[1], {}) : null; }

const HOST_FUNCTIONS = Object.assign(Object.create(null), FILE_FUNCTIONS, {
  'значениевстрокувнутр': (h, a) => { const t = internString(h, a[0] || h.UNDEF); return t == null ? h.innerStandIn(a[0]) : h.str(t); },
  'значениеизстрокивнутр': (h, a) => {
    if (hStr(a[0]) == null) return null;
    const held = h.innerOfStandIn(a[0].v);
    if (held) return held;
    const v = internValue(h, a[0].v);
    if (v === undefined) h.fail('Ошибка формата потока', h.hostNode);
    return v;
  },
});
HOST_FUNCTIONS.valuetostringinternal = HOST_FUNCTIONS['значениевстрокувнутр'];
HOST_FUNCTIONS.valuefromstringinternal = HOST_FUNCTIONS['значениеизстрокивнутр'];
export const isHostFunction = (l) => l in HOST_FUNCTIONS;
export function hostFunction(h, l, args, node) { h.hostNode = node; return HOST_FUNCTIONS[l](h, args); }

export function hostMethod(h, rec, l, args, node) { h.hostNode = node; return rec.host.method ? rec.host.method(h, rec, l, args) : undefined; }
export function hostGet(h, rec, l, node) { h.hostNode = node; return rec.host.get ? rec.host.get(h, rec, l) : undefined; }
export function hostSet(h, rec, l, value, name, node) { h.hostNode = node; return !!rec.host.set && rec.host.set(h, rec, l, value, name); }
export function hostItems(h, rec) { return rec.host.items ? rec.host.items(h, rec) : undefined; }
