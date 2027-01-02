// More functions of the global context as 1C 8.3.27 computes them
// (bsl-builtins.1c.json): СтрокаСЧислом, КодироватьСтроку and
// РаскодироватьСтроку, the XML types of values, characters XML does not
// allow, dates of JSON, full names of predefined values. What depends on the
// session (its time zone) stays unknown.
import { formatValue } from './bsl-builtins.mjs';
import { refSpelling, refTypeOf } from './mocks.mjs';

const PF_XS = 'http://www.w3.org/2001/XMLSchema';
const PF_DATA = 'http://v8.1c.ru/data';
const PF_CORE = 'http://v8.1c.ru/8.1/data/core';
// Types of the platform and their XML types: [name, namespace]; null — the type has none.
const PF_XML = {
  'Строка': ['string', PF_XS], 'Число': ['decimal', PF_XS], 'Булево': ['boolean', PF_XS], 'Дата': ['dateTime', PF_XS],
  'ДвоичныеДанные': ['base64Binary', PF_XS], 'УникальныйИдентификатор': ['UUID', PF_DATA],
  'ВидДвиженияНакопления': ['AccumulationMovementType', PF_DATA], 'ВидДвиженияБухгалтерии': ['AccountingMovementType', PF_DATA],
  'ВидСчета': ['AccountType', PF_DATA], 'Null': ['Null', PF_DATA], 'ХранилищеЗначения': ['ValueStorage', PF_DATA], 'Тип': ['Type', PF_DATA],
  'ОписаниеТипов': ['TypeDescription', PF_DATA],
  'Неопределено': null, 'Массив': null, 'ФиксированныйМассив': null, 'Структура': null, 'ФиксированнаяСтруктура': null,
  'Соответствие': null, 'ФиксированноеСоответствие': null, 'ТаблицаЗначений': null, 'СписокЗначений': null, 'Запрос': null,
  'ВидСравнения': null, 'Цвет': null,
};
// Names of the namespace core ИзXMLТипа gives no type for (checked in 1C).
const PF_CORE_NONE = new Set(['Array', 'Structure', 'Null', 'ValueStorage', 'Type', 'TypeDescription']);
const PF_XML_EN = { String: 'Строка', Number: 'Число', Boolean: 'Булево', Date: 'Дата', BinaryData: 'ДвоичныеДанные', UUID: 'УникальныйИдентификатор',
  Undefined: 'Неопределено', Array: 'Массив', FixedArray: 'ФиксированныйМассив', Structure: 'Структура', FixedStructure: 'ФиксированнаяСтруктура',
  Map: 'Соответствие', FixedMap: 'ФиксированноеСоответствие', ValueTable: 'ТаблицаЗначений', ValueList: 'СписокЗначений', Query: 'Запрос' };

// Types of the configuration's objects: CatalogRef.X and so on, no namespace (checked in 1C).
const PF_REF = { 'справочникссылка': 'CatalogRef', 'справочникобъект': 'CatalogObject', 'документссылка': 'DocumentRef', 'документобъект': 'DocumentObject',
  'перечислениессылка': 'EnumRef', 'планвидовхарактеристикссылка': 'ChartOfCharacteristicTypesRef', 'планвидовхарактеристикобъект': 'ChartOfCharacteristicTypesObject',
  'плансчетовссылка': 'ChartOfAccountsRef', 'плансчетовобъект': 'ChartOfAccountsObject', 'планвидоврасчетассылка': 'ChartOfCalculationTypesRef',
  'планвидоврасчетаобъект': 'ChartOfCalculationTypesObject', 'бизнеспроцессссылка': 'BusinessProcessRef', 'задачассылка': 'TaskRef', 'планобменассылка': 'ExchangePlanRef' };

function pfXmlRec(t) {
  const props = new Map();
  for (const [ru, en, v] of [['имятипа', 'typename', t[0]], ['uriпространстваимен', 'namespaceuri', t[1]]]) { props.set(ru, { k: 'str', v }); props.set(en, { k: 'str', v }); }
  return { k: 'rec', type: 'ТипДанныхXML', text: 'ТипДанныхXML', shown: 'ТипДанныхXML', exactType: true, props, calls: [], items: [], itemConds: [], xmlType: t };
}

function pfXmlType(typeName) {
  const ref = /^([\p{L}]+)\.([\p{L}\d_]+)$/u.exec(String(typeName));
  if (ref && PF_REF[ref[1].toLowerCase()]) return pfXmlRec([PF_REF[ref[1].toLowerCase()] + '.' + ref[2], '']);
  const name = PF_XML_EN[typeName] || Object.keys(PF_XML).find((k) => k.toLowerCase() === String(typeName).toLowerCase());
  if (!name) return undefined;
  const t = PF_XML[name];
  return t ? pfXmlRec(t) : { k: 'undef' };
}

// Characters XML 1.0 does not allow; for 1.1 the platform drops the C1 controls too (but NEL).
function pfXmlBad(code, next, prev, v11) {
  if (code >= 0xd800 && code <= 0xdbff) return !(next >= 0xdc00 && next <= 0xdfff);
  if (code >= 0xdc00 && code <= 0xdfff) return !(prev >= 0xd800 && prev <= 0xdbff);
  if (code === 0xfffe || code === 0xffff) return true;
  if (v11 && code >= 0x7f && code <= 0x9f && code !== 0x85) return true;
  return code < 0x20 && code !== 9 && code !== 10 && code !== 13;
}

// %XX of a URL: КодировкаURL keeps the unreserved characters, URLВКодировкеURL
// the reserved ones and «%» too.
const PF_UNRESERVED = /[A-Za-z0-9\-_.~]/;
const PF_URL_KEPT = /[A-Za-z0-9\-_.~!*'();:@&=+$,/?#[\]%]/;

export const PLATFORM_FUNCTIONS = (() => {
  const S = (v) => ({ k: 'str', v: String(v) });
  const N = (v) => ({ k: 'num', v });
  const UNDEF = { k: 'undef' };
  const MISMATCH = (n) => ({ k: 'error', text: "Несоответствие типов (параметр номер '" + n + "')" });
  const BAD = (n) => ({ k: 'error', text: "Недопустимое значение параметра (параметр номер '" + n + "')" });
  const SURE = new Set(['str', 'num', 'bool', 'date', 'undef', 'null', 'array', 'struct', 'type']);
  const given = (x) => x && !x.omitted;
  const fns = {};
  const def = (names, fn) => { for (const n of names.split(' ')) fns[n] = fn; };

  // СтрокаСЧислом(ИсходнаяСтрока, Число, ВидЧисловогоЗначения, ФорматнаяСтрокаЧисла):
  // six forms (zero, one, two, few, many, other) by the plural rules of the
  // language (L= of the format, Russian by default); %1 is the formatted number.
  def('строкасчислом numberwithstring', (a) => {
    if (!a[0] || a[0].k !== 'str') return null;
    let n = a[1];
    if (n && n.k === 'str' && /^\s*[-+]?\d+([.,]\d+)?\s*$/.test(n.v)) n = N(Number(n.v.replace(',', '.')));
    if (!n || n.k !== 'num' || !a[2] || a[2].k !== 'enum') return null;
    const ordinal = /\.(Порядковое|Ordinal)$/i.test(a[2].text);
    if (!ordinal && !/\.(Количественное|Cardinal)$/i.test(a[2].text)) return null;
    const forms = a[0].v.split(';');
    if (forms.length !== 6) return { k: 'error', text: 'Неверное количество категорий в исходной строке.' };
    const spec = given(a[3]) ? a[3] : null;
    if (spec && spec.k !== 'str') return null;
    const lang = spec ? (/(?:^|;)\s*L\s*=\s*([A-Za-z_]+)/i.exec(spec.v) || [])[1] : null;
    let category;
    try { category = new Intl.PluralRules((lang || 'ru').replace('_', '-'), { type: ordinal ? 'ordinal' : 'cardinal' }).select(n.v); } catch { return null; }
    const form = forms[['zero', 'one', 'two', 'few', 'many', 'other'].indexOf(category)];
    const shown = formatValue(n, spec || undefined);
    if (form == null || !shown || shown.k !== 'str') return null;
    return S(form.trim().split('%1').join(shown.v));
  });

  def('кодироватьстроку encodestring', (a) => {
    const refused = pfEncodingRefused(a);
    if (refused) return refused;
    if (!a[0] || a[0].k !== 'str' || !a[1] || a[1].k !== 'enum') return null;
    const whole = /\.(URLВКодировкеURL|URLInURLEncoding)$/i.test(a[1].text);
    if (!whole && !/\.(КодировкаURL|URLEncoding)$/i.test(a[1].text)) return null;
    const enc = given(a[2]) ? (a[2].k === 'str' ? a[2].v.trim().toLowerCase() : null) : 'utf-8';
    const bytesOf = enc === 'utf-8' || enc === 'utf8' ? (ch) => new TextEncoder().encode(ch) : enc === 'utf-16' ? pfUtf16 : PF_BYTE_CODES[enc] ? (ch) => pfByteOf(PF_BYTE_CODES[enc], ch) : null;
    if (!bytesOf) return null;
    let out = '';
    for (const ch of a[0].v) {
      if ((whole ? PF_URL_KEPT : PF_UNRESERVED).test(ch)) { out += ch; continue; }
      // A character beyond the 16-bit range: «??», as 1C gives it.
      if (ch.length === 2) { out += '%3F%3F'; continue; }
      const b = bytesOf(ch);
      if (!b) return null;
      for (const x of b) out += '%' + x.toString(16).toUpperCase().padStart(2, '0');
    }
    return S(out);
  });

  def('раскодироватьстроку decodestring', (a) => {
    const refused = pfEncodingRefused(a);
    if (refused) return refused;
    if (!a[0] || a[0].k !== 'str' || !a[1] || a[1].k !== 'enum') return null;
    if (!/\.(URLВКодировкеURL|URLInURLEncoding|КодировкаURL|URLEncoding)$/i.test(a[1].text)) return null;
    const enc = given(a[2]) ? (a[2].k === 'str' ? a[2].v.trim().toLowerCase() : null) : 'utf-8';
    const label = enc === 'utf-8' || enc === 'utf8' ? 'utf-8' : enc === 'windows-1251' ? 'windows-1251' : null;
    if (!label) return null;
    // Runs of %XX are bytes of the encoding; a broken % is itself.
    const t = a[0].v;
    let out = '';
    for (let i = 0; i < t.length;) {
      const bytes = [];
      while (t[i] === '%' && /^[0-9a-f]{2}$/i.test(t.slice(i + 1, i + 3))) { bytes.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 3; }
      if (bytes.length) {
        try { out += new TextDecoder(label, { fatal: true }).decode(Uint8Array.from(bytes)); } catch { return null; }
        continue;
      }
      out += t[i];
      i++;
    }
    return S(out);
  });

  def('xmlтип xmltype', (a) => {
    const t = a[0];
    if (!t || t.k !== 'type') return t && SURE.has(t.k) ? MISMATCH(1) : null;
    return pfXmlType(t.name) || null;
  });
  def('xmlтипзнч xmltypeof', (a) => {
    const x = a[0];
    if (!x) return null;
    const name = { str: 'Строка', num: 'Число', bool: 'Булево', date: 'Дата', undef: 'Неопределено', null: 'Null', type: 'Тип', typedesc: 'ОписаниеТипов' }[x.k]
      || (x.k === 'enum' && !x.mock && x.field == null && /^[\p{L}]+\.[\p{L}\d_]+$/u.test(x.text) ? x.text.split('.')[0] : null)
      || (x.k === 'array' ? (x.valueTable ? 'ТаблицаЗначений' : x.valueList ? 'СписокЗначений' : 'Массив') : null)
      || (x.k === 'struct' && !x.dcsType ? (x.isMap ? 'Соответствие' : 'Структура') : null)
      || (x.k === 'rec' && x.exactType ? x.type : null)
      || (x.k === 'mdenum' ? refTypeOf(x.text) : null);
    return name ? pfXmlType(name) || null : null;
  });
  def('изxmlтипа fromxmltype', (a) => {
    let name, ns;
    if (a[0] && a[0].k === 'rec' && a[0].xmlType) [name, ns] = a[0].xmlType;
    else if (a[0] && a[0].k === 'str' && a[1] && a[1].k === 'str') { name = a[0].v; ns = a[1].v; }
    else if (a[0] && a[0].k === 'str' && (!a[1] || a[1].omitted)) return MISMATCH(2);
    else return null;
    if (ns && !/^http:\/\/(v8\.1c\.ru|www\.w3\.org)\//.test(ns)) return UNDEF;
    const hit = Object.entries(PF_XML).find(([, t]) => t && t[0] === name && t[1] === ns);
    // A system enumeration's type shows its name as it is.
    if (hit) return /^(ВидДвиженияНакопления|ВидДвиженияБухгалтерии|ВидСчета)$/.test(hit[0]) ? { k: 'type', name: hit[0], sysEnum: true } : { k: 'type', name: hit[0] };
    // The XML Schema types the platform has no type for (int, date, String), no namespace.
    return ns === PF_XS || ns === '' || (ns === PF_CORE && PF_CORE_NONE.has(name)) ? UNDEF : null;
  });

  def('найтинедопустимыесимволыxml findinvalidcharactersxml finddisallowedxmlcharacters', (a) => {
    if (!a[0] || a[0].k !== 'str') return a[0] && SURE.has(a[0].k) ? MISMATCH(1) : null;
    const s = a[0].v;
    let from = 1;
    if (given(a[1])) {
      if (a[1].k !== 'num') return null;
      from = Math.trunc(a[1].v);
      if (from < 1 || from > s.length + 1) return BAD(2);
    }
    for (let i = from - 1; i < s.length; i++) if (pfXmlBad(s.charCodeAt(i), s.charCodeAt(i + 1), s.charCodeAt(i - 1), false)) return N(i + 1);
    return N(0);
  });
  // Checked in 8.5.4 (ОбработкаСтрокиXML has the same method).
  def('удалитьнедопустимыесимволыxml deleteinvalidcharactersxml deletedisallowedxmlcharacters', (a) => {
    if (!a[0] || a[0].k !== 'str') return a[0] && SURE.has(a[0].k) ? MISMATCH(1) : null;
    const v = given(a[1]) ? (a[1].k === 'str' ? a[1].v.trim() : null) : '1.0';
    if (v !== '1.0' && v !== '1.1') return v == null ? null : { k: 'error', text: 'Данная версия XML не поддерживается' };
    const s = a[0].v;
    let out = '';
    for (let i = 0; i < s.length; i++) if (!pfXmlBad(s.charCodeAt(i), s.charCodeAt(i + 1), s.charCodeAt(i - 1), v === '1.1')) out += s[i];
    return S(out);
  });

  // Dates of JSON: the local date in ISO; another variant needs the session's time zone.
  def('записатьдатуjson writejsondate', (a) => {
    const d = a[0];
    if (!d || d.k !== 'date') return d && SURE.has(d.k) ? MISMATCH(1) : null;
    if (!a[1] || a[1].k !== 'enum') return null;
    const variant = given(a[2]) ? (a[2].k === 'enum' ? a[2].text : null) : 'ЛокальнаяДата';
    if (!variant || !/(^|\.)(ЛокальнаяДата|LocalDate)$/i.test(variant)) return null;
    const m = /\.(ISO|JavaScript|Microsoft)$/i.exec(a[1].text);
    if (!m) return null;
    if (!/^iso$/i.test(m[1])) return { k: 'error', text: 'Невозможно сохранить локальную дату в формате ' + (/^javascript$/i.test(m[1]) ? 'JavaScript' : 'Microsoft') };
    const v = d.v;
    return S(v.slice(0, 4) + '-' + v.slice(4, 6) + '-' + v.slice(6, 8) + 'T' + v.slice(8, 10) + ':' + v.slice(10, 12) + ':' + v.slice(12, 14));
  });
  def('прочитатьдатуjson readjsondate', (a) => {
    const s = a[0];
    if (!s || s.k !== 'str') return s && SURE.has(s.k) ? MISMATCH(1) : null;
    if (!a[1] || a[1].k !== 'enum' || !/\.ISO$/i.test(a[1].text)) return null;
    const m = /^(\d{4})-?(\d{2})-?(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?)?$/.exec(s.v.trim());
    if (m) return { k: 'date', v: m[1] + m[2] + m[3] + (m[4] || '00') + (m[5] || '00') + (m[6] || '00') };
    // No digits at all: no date.
    return /\d/.test(s.v) ? null : { k: 'error', text: "Представление даты имеет неверный формат ('" + s.v + "')" };
  });

  def('получитьполноеимяпредопределенногозначения getpredefinedvaluefullname', (a) => {
    const x = a[0];
    if (!x) return null;
    // A reference of the configuration: Справочник.Валюты.Рубль, Перечисление.X.ПустаяСсылка.
    if (x.k === 'mdenum' && !x.mock) {
      const parts = refSpelling(x.text).split('.');
      const kind = { 'справочники': 'Справочник', 'перечисления': 'Перечисление', 'документы': 'Документ', 'планывидовхарактеристик': 'ПланВидовХарактеристик',
        'планысчетов': 'ПланСчетов', 'планывидоврасчета': 'ПланВидовРасчета' }[parts[0].toLowerCase()];
      return kind && parts.length === 3 && /^[\p{L}_][\p{L}\d_]*$/u.test(parts[2]) ? S(kind + '.' + parts[1] + '.' + parts[2]) : null;
    }
    // A value of a system enumeration: its text.
    if (x.k === 'enum' && !x.mock && x.field == null && /^[\p{L}]+\.[\p{L}\d_]+$/u.test(x.text)) return S(x.text);
    if (x.k === 'num' || x.k === 'str' || x.k === 'bool' || x.k === 'date' || x.k === 'undef' || x.k === 'null') return { k: 'error', text: 'Предопределенное значение "" не найдено.' };
    return null;
  });
  return fns;
})();

// The encodings of one byte: the name in 1C and that of the decoder.
const PF_BYTE_CODES = { 'windows-1251': 'windows-1251', cp1251: 'windows-1251', 'windows-1252': 'windows-1252', cp866: 'ibm866', ibm866: 'ibm866', 'koi8-r': 'koi8-r', 'iso-8859-5': 'iso-8859-5' };
const PF_BYTES = {};
function pfByteOf(code, ch) {
  PF_BYTES[code] ||= [...new TextDecoder(code).decode(Uint8Array.from({ length: 256 }, (_, i) => i))];
  const b = PF_BYTES[code].indexOf(ch);
  return b < 0 ? null : [b];
}
// Every character is encoded apart, each with its own mark of the order of bytes.
const pfUtf16 = (ch) => [0xff, 0xfe, ch.charCodeAt(0) & 255, ch.charCodeAt(0) >> 8];

// A name that is none of an encoding, then the way that is none of the enumeration.
function pfEncodingRefused(a) {
  const e = a[2];
  const wrong = (shown) => ({ k: 'error', text: 'Неправильное имя кодировки' + (shown ? " '" + shown + "'" : '') });
  if (e && !e.omitted) {
    if (e.k === 'undef' && !e.mock) return wrong('');
    if (e.k === 'num' || (e.k === 'str' && !/^[a-z][\w.:\-]*$/i.test(e.v.trim()))) return wrong(String(e.v));
  }
  return a[1] && (['str', 'num', 'bool', 'date', 'array', 'struct', 'type'].includes(a[1].k) || (a[1].k === 'undef' && !a[1].mock)) ? { k: 'error', text: "Недопустимое значение параметра (параметр номер '2')" } : null;
}
