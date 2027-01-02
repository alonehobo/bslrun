// Small objects of the platform that only keep what the code put into them: an internet mail message with its addresses, texts and
// attachments, БлокировкаДанных, СравнениеЗначений, ИнтернетПрокси, the generators of random numbers and passwords.
// As 1C 8.5.4 answers (bsl-dom.1c.json).
import { hostRec, hostRaw, hRaw, hSet, hStr, hOk } from './bsl-host.mjs';

const itWrong = (h, n) => h.fail(`Несоответствие типов (параметр номер '${n}')`, h.hostNode);
const itEnum = (text) => ({ k: 'enum', text });
export const itIsEnum = (x, ru, en) => !!x && x.k === 'enum' && new RegExp(`^(${ru}|${en})\\.`, 'i').test(x.text);

// Properties kept as they are set: name -> [English name, what may be put: s text, n number, b logical, * any, r read only, e enumeration].
function itFields(table) {
  const by = new Map();
  for (const line of table.split('|')) { const [ru, en, kind, ...sys] = line.split(' '), d = { key: ru.toLowerCase(), kind, sys }; by.set(d.key, d); by.set(en.toLowerCase(), d); }
  return {
    closed: true,
    get(h, rec, l) { const d = by.get(l); if (!d) return undefined; const v = rec.state.get(d.key); return !v ? h.UNDEF : v.k === 'unknown' ? null : v; },
    set(h, rec, l, value, name) {
      const d = by.get(l);
      if (!d) return false;
      if (d.kind === 'r') h.fail('Поле объекта недоступно для записи (' + name + ')', h.hostNode);
      let v = value;
      if (value.k !== 'unknown') {
        if (d.kind === 's' && value.k !== 'str') v = value.k === 'undef' ? h.str('') : h.text(value) == null ? null : h.str(h.text(value));
        if ((d.kind === 'e' && !itIsEnum(value, ...d.sys)) || (d.kind === 'n' && value.k !== 'num') || (d.kind === 'b' && value.k !== 'bool')) h.fail('Несоответствие типов', h.hostNode);
      }
      hSet(h, rec, d.key, v);
      if (rec.host.after) rec.host.after(h, rec, d.key);
      return true;
    },
  };
}
// A collection of items: list — a raw slot.
export function itList(make, more = {}) {
  const at = (h, rec, x) => { const list = hRaw(rec, 'list'); return !list || !x || x.k === 'unknown' ? null : x.k === 'num' ? Math.trunc(x.v) : list.indexOf(x); };
  return {
    closed: true,
    items: (h, rec) => hRaw(rec, 'list') || null,
    method(h, rec, l, args) {
      const list = hRaw(rec, 'list');
      switch (l) {
        case 'количество': case 'count': return list ? h.num(list.length) : null;
        case 'получить': case 'get': { const i = at(h, rec, args[0]); return i === null ? null : list[i] || h.UNDEF; }
        case 'добавить': case 'add': { if (!make) return undefined; const made = make(h, args); hSet(h, rec, 'list', list ? hostRaw([...list, made]) : null); return made; }
        case 'удалить': case 'delete': { if (more.keep) return undefined; const i = at(h, rec, args[0]); hSet(h, rec, 'list', i === null ? null : hostRaw(list.filter((x, k) => k !== i))); return h.UNDEF; }
        case 'очистить': case 'clear': if (more.keep) return undefined; hSet(h, rec, 'list', hostRaw([])); return h.UNDEF;
        default: return more.method ? more.method(h, rec, l, args) : undefined;
      }
    },
  };
}
const itNew = (h, type, host, state) => hostRec(h, type, host, state);
const itEmptyList = (h, type, host) => itNew(h, type, host, { list: hostRaw([]) });

// ---------- ИнтернетПочтовоеСообщение ----------
const itAddress = itFields('Адрес Address s|ОтображаемоеИмя DisplayName s|Пользователь User s|Сервер Server s|Кодировка Encoding s');
const IT_ADDRESS = {
  ...itAddress,
  // The address and its two parts follow each other.
  after(h, rec, key) {
    const part = (k) => hStr(rec.state.get(k));
    if (key === 'адрес') {
      const t = part('адрес'), i = t == null ? -1 : t.indexOf('@');
      hSet(h, rec, 'пользователь', t == null ? null : h.str(i < 0 ? t : t.slice(0, i)));
      hSet(h, rec, 'сервер', t == null ? null : h.str(i < 0 ? '' : t.slice(i + 1).split('@')[0]));
    }
    if (/^(адрес|пользователь|сервер)$/.test(key)) { const u = part('пользователь'), s = part('сервер'); hSet(h, rec, 'адрес', u == null || s == null ? null : h.str(s ? u + '@' + s : '')); }
  },
};
function itNewAddress(h, text) {
  const rec = itNew(h, 'ИнтернетПочтовыйАдрес', IT_ADDRESS, Object.fromEntries(['адрес', 'отображаемоеимя', 'пользователь', 'сервер', 'кодировка'].map((k) => [k, h.str('')])));
  if (text) { hSet(h, rec, 'адрес', text); IT_ADDRESS.after(h, rec, 'адрес'); }
  return rec;
}
const IT_ADDRESSES = itList((h, a) => mailSender(h, hOk(a[0]) ? a[0] : h.str('')));
const IT_TEXT = itFields('Текст Text s|ТипТекста TextType e ТипТекстаПочтовогоСообщения InternetMailTextType|Кодировка Encoding s');
const IT_TEXTS = itList((h, a) => itNew(h, 'ИнтернетТекстПочтовогоСообщения', IT_TEXT, {
  'текст': !a[0] || a[0].k === 'unknown' ? a[0] || h.str('') : h.str(hStr(a[0]) ?? ''), 'кодировка': h.str(''),
  'типтекста': !hOk(a[1]) ? itEnum('ТипТекстаПочтовогоСообщения.ПростойТекст') : a[1].k === 'enum' || a[1].k === 'unknown' ? a[1] : itEnum('ТипТекстаПочтовогоСообщения.ПроизвольныйТекст'),
}));
const IT_ATTACHMENT = itFields('Данные Data *|Имя Name s|ИмяФайла FileName s|Идентификатор CID s|Кодировка Encoding s|ТипСодержимого MIMEType s|СпособКодирования EncodingMode e СпособКодированияИнтернетПочтовогоВложения InternetMailAttachmentEncodingMode');
const IT_ATTACHMENTS = itList((h, a) => {
  const x = a[0], name = hOk(a[1]) ? a[1] : null;
  let data = x;
  if (x && x.k === 'str') { const b = h.fileBytes(x); data = b ? h.binary(b.slice()) : { k: 'unknown', text: 'Вложение' }; } else if (x && x.k !== 'rec' && x.k !== 'unknown') itWrong(h, 1);
  const own = name || (x.k === 'str' ? h.str(x.v.replace(/^.*[\\/]/, '')) : h.str(''));
  return itNew(h, 'ИнтернетПочтовоеВложение', IT_ATTACHMENT, { 'данные': data, 'имя': own, 'имяфайла': own, 'идентификатор': h.str(''), 'кодировка': h.str(''), 'типсодержимого': h.str(''), 'способкодирования': itEnum('СпособКодированияИнтернетПочтовогоВложения.MIME') });
});
const IT_CHILD = {
  'интернетпочтовыеадреса': (h) => itEmptyList(h, 'ИнтернетПочтовыеАдреса', IT_ADDRESSES),
  'интернеттекстыпочтовогосообщения': (h) => itEmptyList(h, 'ИнтернетТекстыПочтовогоСообщения', IT_TEXTS),
  'интернетпочтовыевложения': (h) => itEmptyList(h, 'ИнтернетПочтовыеВложения', IT_ATTACHMENTS),
  'интернетпочтовыйадрес': (h) => itNewAddress(h),
};
/** An object a property of a fresh one gives, when it is one of these; null — it is not. */
export function hostChild(h, type) { const make = Object.hasOwn(IT_CHILD, type.toLowerCase()) ? IT_CHILD[type.toLowerCase()] : null; return make ? make(h) : null; }
/** What ИнтернетПочтовоеСообщение.Отправитель takes: an address or its text; anything else leaves an empty one. */
export function mailSender(h, value) {
  if (value.k === 'str') return itNewAddress(h, value);
  if (value.k === 'rec' && value.host === IT_ADDRESS) return value;
  if (value.k !== 'unknown') return itNewAddress(h);
  const rec = itNewAddress(h);
  for (const k of ['адрес', 'пользователь', 'сервер']) hSet(h, rec, k, null);
  return rec;
}
/** A method of a message that rewrites what is in it: texts of HTML are written anew, source data replace all. */
export function mailCalled(h, rec, l) {
  const all = l === 'установитьисходныеданные';
  if (!all && l !== 'обработатьтексты') return;
  for (const [key, x] of rec.props) {
    if (!x || !x.host || !(x.state.has('list') ? all || key === 'тексты' || key === 'texts' : all)) continue;
    if (!x.state.has('list')) for (const k of x.state.keys()) hSet(h, x, k, null);
    else if (all || (hRaw(x, 'list') || []).some((t) => !/\.(ПростойТекст|PlainText)$/.test((t.state.get('типтекста') || {}).text || ''))) hSet(h, x, 'list', null);
  }
}

// ---------- БлокировкаДанных ----------
const IT_LOCK_KINDS = 'справочник catalog документ document регистрсведений informationregister регистрнакопления accumulationregister регистрбухгалтерии accountingregister регистррасчета calculationregister константа constant планвидовхарактеристик chartofcharacteristictypes плансчетов chartofaccounts планвидоврасчета chartofcalculationtypes планобмена exchangeplan бизнеспроцесс businessprocess задача task последовательность sequence перерасчет recalculation внешнийисточникданных externaldatasource'.split(' ');
function itSpace(h, x, bad) {
  const t = hStr(x);
  if (t == null) return;
  const parts = t.toLowerCase().split('.'), record = /^(наборзаписей|recordset)$/.test(parts[2] || '');
  if (!IT_LOCK_KINDS.includes(parts[0]) || (record && /^(регистрсведений|informationregister)$/.test(parts[0])) || h.hasObject(t.split('.').slice(0, 2).join('.')) === false) bad(t);
}
const IT_LOCK_FIELD = itFields('Поле Field r|Значение Value *|КолонкаИсточникаДанных DataSourceColumn s');
const IT_ARRAY_EDGE = 'Индекс находится за границами массива';
const IT_LOCK_FIELDS = Object.assign(itList(null, { keep: true }), { outOfRange: IT_ARRAY_EDGE });
const itLockItem = itFields('Режим Mode e РежимБлокировкиДанных DataLockMode|Область Region s|ИсточникДанных DataSource *|Поля Fields r');
const IT_LOCK_ITEM = {
  ...itLockItem,
  set(h, rec, l, value, name) { if (/^(область|region)$/.test(l)) itSpace(h, value, () => h.fail('Недопустимое значение', h.hostNode)); return itLockItem.set(h, rec, l, value, name); },
  method(h, rec, l, args) {
    const column = l === 'использоватьизисточникаданных' || l === 'usefromdatasource';
    if (!column && l !== 'установитьзначение' && l !== 'setvalue') return undefined;
    const fields = rec.state.get('поля'), list = hRaw(fields, 'list'), name = hStr(args[0]);
    // A field the space has not is passed over by 1C: of the others only the reference is sure to be one.
    if (!list || name == null || column || !/^(ссылка|ref)$/i.test(name)) { hSet(h, fields, 'list', null); return h.UNDEF; }
    if (!list.length) hSet(h, fields, 'list', hostRaw([ itNew(h, 'ПолеЭлементаБлокировкиДанных', IT_LOCK_FIELD, { 'поле': h.str(name), 'значение': args[1] || h.UNDEF, 'колонкаисточникаданных': h.str('') })]));
    return h.UNDEF;
  },
};
const IT_LOCK = itList((h, a) => {
  if (hOk(a[0]) && a[0].k !== 'str' && a[0].k !== 'unknown') itWrong(h, 1);
  if (hOk(a[0])) itSpace(h, a[0], (t) => h.fail(`Недопустимое значение параметра (параметр номер '1') (Неверное имя пространства блокировок - ${t})`, h.hostNode));
  return itNew(h, 'ЭлементБлокировкиДанных', IT_LOCK_ITEM, { 'режим': itEnum('РежимБлокировкиДанных.Исключительный'), 'область': hOk(a[0]) ? a[0] : h.str(''), 'источникданных': h.UNDEF, 'поля': itEmptyList(h, 'ПоляЭлементаБлокировкиДанных', IT_LOCK_FIELDS) });
}, {
  keep: true,
  // Whether it is in a transaction of managed locks the run does not tell: another session never holds anything here.
  method: (h, rec, l) => (l === 'заблокировать' || l === 'lock' ? h.UNDEF : undefined),
});
IT_LOCK.outOfRange = IT_ARRAY_EDGE;
export const newDataLock = (h) => itEmptyList(h, 'БлокировкаДанных', IT_LOCK);

// ---------- СравнениеЗначений ----------
const IT_SIMPLE = { undef: 1, null: 1, bool: 1, num: 1, str: 1, date: 1 };
export const newCompareValues = (h) => itNew(h, 'СравнениеЗначений', {
  method(hs, rec, l, args) {
    if (l !== 'сравнить' && l !== 'compare') return undefined;
    const [a, b] = args;
    if (!a || !b) return hs.fail('Недостаточно фактических параметров', hs.hostNode);
    if (a.k === 'unknown' || b.k === 'unknown') return null;
    const x = IT_SIMPLE[a.k], y = IT_SIMPLE[b.k];
    // Spaces at the end of a string do not count.
    const bare = (v) => (v.k === 'str' ? hs.str(v.v.trimEnd()) : v);
    if (x && y) return hs.num(Math.sign(hs.compare(bare(a), bare(b))));
    // A simple value goes before any other.
    if (x || y) return hs.num(x ? -1 : 1);
    return a === b || hs.a.valuesEqual(a, b) === true || (/^(array|struct)$/.test(a.k) && a.k === b.k) ? hs.num(0) : null;
  },
}, {});

// ---------- ИнтернетПрокси ----------
const itProtocol = (h, x) => { const p = hStr(x); return p == null ? null : /^(http|https|ftp)$/i.test(p) ? p.toLowerCase() : h.fail("Недопустимое значение параметра (параметр номер '1')", h.hostNode); };
const itProxyFields = itFields('НеИспользоватьПроксиДляЛокальныхАдресов BypassProxyOnLocal b|НеИспользоватьПроксиДляАдресов BypassProxyOnAddresses *|Пользователь User s|Пароль Password s');
const IT_PROXY = {
  ...itProxyFields,
  method(h, rec, l, args) {
    if (l === 'установить' || l === 'set') {
      const p = itProtocol(h, args[0]), all = hRaw(rec, 'set');
      hSet(h, rec, 'set', p && all ? hostRaw({ ...all, [p]: args.slice(1) }) : null);
      return h.UNDEF;
    }
    const i = { 'сервер': 0, server: 0, 'порт': 1, port: 1, 'пользователь': 2, user: 2, 'пароль': 3, password: 3, 'использоватьаутентификациюос': 4, useosauthentication: 4 }[l];
    if (i === undefined) return undefined;
    const all = hRaw(rec, 'set'), p = hOk(args[0]) ? itProtocol(h, args[0]) : '';
    if (!all || p === null) return null;
    const own = Object.hasOwn(all, p) ? all[p] : null;
    if (own && hOk(own[i])) return own[i].k === 'unknown' ? null : own[i];
    // Without settings of its own a protocol has those of the system: of the computer 1C works on.
    if (!own && rec.system) return null;
    return i === 1 ? h.num(0) : i === 4 ? h.bool(true) : i === 0 ? h.str('') : rec.state.get(i === 2 ? 'пользователь' : 'пароль');
  },
};
export function newProxy(h, args) {
  if (hOk(args[0]) && args[0].k !== 'bool') { if (args[0].k !== 'unknown') itWrong(h, 1); return null; }
  const system = !hOk(args[0]) || args[0].v;
  const rec = itNew(h, 'ИнтернетПрокси', IT_PROXY, { set: hostRaw({}), 'неиспользоватьпроксидлялокальныхадресов': h.bool(true), 'неиспользоватьпроксидляадресов': system ? { k: 'unknown', text: 'ИнтернетПрокси' } : h.array([]), 'пользователь': h.str(''), 'пароль': h.str('') });
  rec.system = system;
  return rec;
}

// ---------- ГенераторСлучайныхЧисел, ГенераторСлучайныхПаролей: any value they may give ----------
const IT_LAST = 4294967295;
export function newRandomNumbers(h, args) {
  if (hOk(args[0]) && args[0].k !== 'num' && args[0].k !== 'unknown') itWrong(h, 1);
  return itNew(h, 'ГенераторСлучайныхЧисел', {
    method(hs, rec, l, a) {
      if (l !== 'случайноечисло' && l !== 'randomnumber') return undefined;
      const edge = (i, name, none) => {
        if (!hOk(a[i])) return none;
        if (a[i].k !== 'num') { if (a[i].k !== 'unknown') itWrong(hs, i + 1); return null; }
        return a[i].v < 0 || a[i].v > IT_LAST ? hs.fail(`Значение поля "${name}" должно быть целым числом в диапазоне от 0 до ${IT_LAST}`, hs.hostNode) : Math.trunc(a[i].v);
      };
      const low = edge(0, 'НижняяГраница', 0), high = edge(1, 'ВерхняяГраница', IT_LAST);
      return low === null || high === null ? null : hs.num(high <= low ? low : low + Math.floor(Math.random() * (high - low + 1)));
    },
  }, {});
}
export const newRandomPasswords = (h) => itNew(h, 'ГенераторСлучайныхПаролей', {
  method(hs, rec, l, a) {
    if (l !== 'случайныйпароль' && l !== 'randompassword') return undefined;
    if (hOk(a[1]) && a[1].k === 'str') hs.fail("Недопустимое значение параметра (параметр номер '2')", hs.hostNode);
    if (hOk(a[1]) || (hOk(a[0]) && a[0].k !== 'num')) return null;
    const size = hOk(a[0]) ? a[0].v : 7, letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    if (size < 1 || size > 99) hs.fail('Длина генерируемого пароля должна находиться в диапазоне от 1 до 99 символов', hs.hostNode);
    return hs.str(Array.from({ length: Math.trunc(size) }, () => letters[Math.floor(Math.random() * letters.length)]).join(''));
  },
}, {});

// ---------- ЗащищенноеСоединениеOpenSSL, МоментВремени с уточнением периода ----------
const IT_SECURE = itFields('СертификатКлиента ClientCertificate *|СертификатыУдостоверяющихЦентров CertificationAuthorityCertificates *|РежимПроверкиОтзываTLSСертификатаСервера ServerTLSCertificateRevocationCheckMode e РежимПроверкиОтзываTLSСертификатаСервера ServerTLSCertificateRevocationCheckMode');
export const newSecureConnection = (h, a) => itNew(h, 'ЗащищенноеСоединениеOpenSSL', IT_SECURE, { 'сертификатклиента': hOk(a[0]) ? a[0] : h.UNDEF, 'сертификатыудостоверяющихцентров': hOk(a[1]) ? a[1] : h.UNDEF, 'режимпроверкиотзываtlsсертификатасервера': hOk(a[2]) ? a[2] : itEnum('РежимПроверкиОтзываTLSСертификатаСервера.МягкаяПроверкаОтзываСертификатов') });
export function newSharpMoment(h, a) {
  const rec = itNew(h, 'МоментВременисУточнениемПериода', { closed: true }, {});
  rec.shown = a[0] && a[0].k === 'date' && !hOk(a[1]) ? h.text(a[0]) : null;
  return rec;
}
