// Functions of the 1C global context the interpreter computes as the platform
// does: strings, numbers, dates, bits, formatting and conversion. Each takes
// the argument values (forced) and gives a value, or null when an argument is
// not one it can compute with (then the call stays unknown). Data of the base
// (queries, references' attributes) is not here: the analysis asks for it.
// Values: { k: 'str' | 'num' | 'bool' | 'date' | 'undef' | 'null' | 'type', v }
// as form-interpreter.mjs has them; a date's v is «ГГГГММДДччммсс».

// A value table's row added by Добавить: { k: 'struct', map, columns }. Its
// table (owner) and where it was added (srcEffect) are not its own properties,
// as non-enumerable ones on a plain row: a spread, Object.entries and a
// structured clone leave them out, and a row costs stores, not two definitions.
export class TableRow {
  #owner;
  #src;
  constructor(map, columns, src) { this.k = 'struct'; this.map = map; this.columns = columns; this.#src = src; }
  get owner() { return this.#owner; }
  set owner(table) { this.#owner = table; }
  get srcEffect() { return this.#src; }
}
import { utcSeconds, dateSeconds, secondsDate, literalDate } from './mocks.mjs';
import { mapFields } from './bsl-map-order.mjs';
import { REGEX_FUNCTIONS } from './bsl-regex.mjs';
import { BINARY_FUNCTIONS } from './bsl-binary.mjs';
import { PLATFORM_FUNCTIONS } from './bsl-platform.mjs';
import { TITLE_FUNCTIONS } from './bsl-titles.mjs';

export const GLOBAL_FUNCTIONS = (() => {
  const S = (v) => ({ k: 'str', v: String(v) });
  const N = (v) => ({ k: 'num', v: tidy(v) });
  const B = (v) => ({ k: 'bool', v: !!v });
  const D = (v) => ({ k: 'date', v });
  const isS = (x) => x && x.k === 'str';
  // An error the call raises in 1C: the interpreter throws it.
  const FAIL = (kind) => ({ k: 'error', text: 'Недопустимое значение аргумента функции\nНеверный формат ' + kind + ' строки' });
  const isN = (x) => x && x.k === 'num';
  const isD = (x) => x && x.k === 'date';
  const none = (x) => !x || x.k === 'undef';
  // Floating point noise of decimal arithmetic (0.1 + 0.2): 1C numbers are decimal.
  function tidy(v) { return Number.isFinite(v) ? Number(v.toPrecision(15)) : v; }
  const parts = (d) => { const x = literalDate(d); return { y: +x.slice(0, 4), mo: +x.slice(4, 6), d: +x.slice(6, 8), h: +x.slice(8, 10), mi: +x.slice(10, 12), s: +x.slice(12, 14) }; };
  const make = (y, mo, d, h = 0, mi = 0, s = 0) => D(secondsDate(utcSeconds(y, mo - 1, d, h, mi, s)));
  const daysIn = (y, mo) => new Date(Date.UTC(y, mo, 0)).getUTCDate();
  // Monday 1 .. Sunday 7.
  const weekday = (dv) => ((Math.floor(dateSeconds(dv) / 86400) % 7) + 10) % 7 + 1;

  // Окр: half away from zero (Окр15как20, the default) or towards it (Окр15как10).
  function round(n, digits, halfDown) {
    const f = Math.pow(10, digits);
    const x = Math.abs(n) * f;
    const whole = Number(x.toPrecision(15));
    const r = halfDown ? Math.ceil(whole - 0.5) : Math.floor(whole + 0.5);
    return Math.sign(n) * r / f;
  }

  const fns = {};
  const def = (names, fn) => { for (const n of names.split(' ')) fns[n] = fn; };

  // Strings.
  // A word starts after a space or a hyphen («O'neil Мак-Дональд», «Где_жз», «Привет.мир»).
  // Words as Unicode divides a text: «д'артаньян» and «a.b» are one word, «а-б» two, and the first letter of «1а» is a capital.
  const capital = (w) => w.replace(/\p{L}/u, (c) => c.toUpperCase());
  let segments = null;
  def('трег title', (a) => {
    if (!isS(a[0])) return null;
    const t = a[0].v.toLowerCase();
    if (/^[\p{L}\s-]*$/u.test(t) || typeof Intl.Segmenter !== 'function') return S(t.replace(/[\p{L}\p{N}]+/gu, capital));
    segments ||= new Intl.Segmenter('ru', { granularity: 'word' });
    return S([...segments.segment(t)].map((x) => capital(x.segment)).join(''));
  });
  def('символ char', (a) => (isN(a[0]) ? S(a[0].v >= 0 && a[0].v < 65536 ? String.fromCharCode(a[0].v) : '') : null));
  def('кодсимвола charcode', (a) => {
    if (!isS(a[0])) return null;
    const pos = isN(a[1]) ? a[1].v : 1;
    return N(pos >= 1 && pos <= a[0].v.length ? a[0].v.charCodeAt(pos - 1) : -1);
  });
  const lines = (t) => t.split(/\r\n|\r|\n/);
  def('стрчислострок strlinecount', (a) => (isS(a[0]) ? N(lines(a[0].v).length) : null));
  def('стрполучитьстроку strgetline', (a) => {
    if (!isS(a[0]) || !isN(a[1])) return null;
    const l = lines(a[0].v);
    return S(a[1].v >= 1 && a[1].v <= l.length ? l[a[1].v - 1] : '');
  });
  def('стрчисловхождений stroccurrencecount', (a) => (isS(a[0]) && isS(a[1]) ? N(a[1].v ? a[0].v.split(a[1].v).length - 1 : 0) : null));
  // Case ignored, in the order of the strings' comparison (Latin before Cyrillic).
  def('стрсравнить strcompare', (a) => {
    if (!isS(a[0]) || !isS(a[1])) return null;
    const r = STR_CASELESS.compare(a[0].v, a[1].v);
    return N(r < 0 ? -1 : r > 0 ? 1 : 0);
  });
  def('найти find', (a) => (isS(a[0]) && isS(a[1]) ? N(a[0].v.indexOf(a[1].v) + 1) : null));
  def('этоадресвременногохранилища istempstorageurl', (a) => (isS(a[0]) ? B(/^e1cib\/tempstorage\//i.test(a[0].v)) : null));

  // Numbers.
  // Of the decimal (bsl decimals below): Окр(1/3, 30) keeps the 27 digits the value has.
  def('цел int', (a) => (isN(a[0]) ? decRound(a[0], 0, 'trunc') : null));
  def('окр round', (a) => {
    if (!isN(a[0]) || !(none(a[1]) || isN(a[1]))) return null;
    const mode = a[2] && a[2].k === 'enum' ? a[2].text : '';
    return decRound(a[0], none(a[1]) ? 0 : Math.trunc(a[1].v), /15(как|As)10$/i.test(mode) || (isN(a[2]) && a[2].v === 0) ? 'down' : 'up');
  });
  const MATH_NAMES = { sqrt: 'Sqrt', exp: 'Exp', log: 'Log', log10: 'Log10', sin: 'Sin', cos: 'Cos', tan: 'Tan', asin: 'ASin', acos: 'ACos', atan: 'ATan' };
  const WRONG = (text) => ({ k: 'error', text });
  const math = (names, f) => def(names, (a) => {
    if (!a.every(isN) || !a.length) return null;
    const v = f(...a.map((x) => x.v));
    return Number.isFinite(v) ? decDoubled(v) : WRONG('Неправильное значение аргумента встроенной функции (' + MATH_NAMES[names] + ')');
  });
  // Pow of integers is exact (1C numbers are decimal): 16^30 keeps its digits.
  def('pow', (a) => {
    if (!(isN(a[0]) && isN(a[1]))) return null;
    const n = a[1].v, [d, s] = decOf(a[0]);
    if (d === 0n && n < 0) return WRONG('Деление на 0 значения типа Numeric');
    if (d < 0n && !Number.isInteger(n)) return WRONG('Возведение отрицательного числа в дробную степень');
    if (Number.isInteger(n) && Math.abs(n) * String(d).length <= 20000) {
      const whole = decNum(d ** BigInt(Math.abs(n)), s * Math.abs(n));
      return n < 0 ? decOp('/', N(1), whole) : whole;
    }
    return decDoubled(Math.pow(a[0].v, n));
  }); math('sqrt', Math.sqrt); math('exp', Math.exp); math('log', Math.log); math('log10', Math.log10);
  math('sin', Math.sin); math('cos', Math.cos); math('tan', Math.tan); math('asin', Math.asin); math('acos', Math.acos); math('atan', Math.atan);
  // The prefix 0x / 0b is required (the syntax help); else the call fails.
  def('числоизшестнадцатеричнойстроки numberfromhexstring', (a) => (!isS(a[0]) ? null : /^0x[0-9a-f]+$/i.test(a[0].v) ? N(parseInt(a[0].v.slice(2), 16)) : FAIL('шестнадцатеричной')));
  def('числоиздвоичнойстроки numberfrombinarystring', (a) => (!isS(a[0]) ? null : /^0b[01]+$/i.test(a[0].v) ? N(parseInt(a[0].v.slice(2), 2)) : FAIL('двоичной')));
  // Bits of 32-bit unsigned numbers.
  const u = (x) => x >>> 0;
  // What is no whole number of 0..4294967295 is refused, a bit out of 0..31 too.
  const wrongBits = (a, place) => {
    const at = a.findIndex((x) => isN(x) && !(Number.isInteger(x.v) && x.v >= 0 && x.v <= 0xFFFFFFFF && !(x.s > 0)));
    if (at >= 0 && !(place && at === 1 && a[1].v < 0)) return { k: 'error', text: 'Недопустимое значение числа' };
    return place && (at === 1 || a[1].v > 31) ? { k: 'error', text: "Недопустимое значение параметра (параметр номер '2')" } : null;
  };
  const bits = (names, f, place) => def(names, (a) => (a.length && a.every(isN) ? wrongBits(a, place) || N(u(f(...a.map((x) => u(x.v))))) : null));
  bits('побитовоеи bitand', (x, y) => x & y);
  bits('побитовоеили bitor', (x, y) => x | y);
  bits('побитовоеисключительноеили bitxor', (x, y) => x ^ y);
  bits('побитовоеине bitandnot', (x, y) => x & ~y);
  bits('побитовоене bitnot', (x) => ~x);
  bits('побитовыйсдвигвлево bitshiftleft', (x, n) => x << n, true);
  bits('побитовыйсдвигвправо bitshiftright', (x, n) => x >>> n, true);
  def('проверитьбит checkbit', (a) => (isN(a[0]) && isN(a[1]) ? wrongBits(a.slice(0, 2), true) || B((u(a[0].v) >>> a[1].v) & 1) : null));
  def('установитьбит setbit', (a) => (isN(a[0]) && isN(a[1]) && a[2] && a[2].k === 'bool' ? wrongBits(a.slice(0, 2), true) || N(u(a[2].v ? a[0].v | (1 << a[1].v) : a[0].v & ~(1 << a[1].v))) : null));
  def('проверитьпобитовоймаске checkbybitmask', (a) => (isN(a[0]) && isN(a[1]) ? wrongBits(a.slice(0, 2)) || B((u(a[0].v) & u(a[1].v)) !== 0) : null));

  // Dates.
  def('час hour', (a) => (isD(a[0]) ? N(parts(a[0].v).h) : null));
  def('минута minute', (a) => (isD(a[0]) ? N(parts(a[0].v).mi) : null));
  def('секунда second', (a) => (isD(a[0]) ? N(parts(a[0].v).s) : null));
  def('деньгода dayofyear', (a) => (isD(a[0]) ? N(Math.floor((dateSeconds(a[0].v.slice(0, 8) + '000000') - utcSeconds(parts(a[0].v).y, 0, 1)) / 86400) + 1) : null));
  // The week of the year as 1C counts it: the week of 1 January is the first, weeks start on Monday.
  def('неделягода weekofyear', (a) => {
    if (!isD(a[0])) return null;
    const p = parts(a[0].v);
    const jan1 = p.y.toString().padStart(4, '0') + '0101000000';
    const day = Math.floor((dateSeconds(a[0].v.slice(0, 8) + '000000') - dateSeconds(jan1)) / 86400);
    return N(Math.floor((day + weekday(jan1) - 1) / 7) + 1);
  });
  const period = (names, begin, end) => {
    def(names.split('|')[0], (a) => (isD(a[0]) ? begin(parts(a[0].v), a[0].v) : null));
    def(names.split('|')[1], (a) => (isD(a[0]) ? end(parts(a[0].v), a[0].v) : null));
  };
  period('началогода begofyear|конецгода endofyear', (p) => make(p.y, 1, 1), (p) => make(p.y, 12, 31, 23, 59, 59));
  period('началоквартала begofquarter|конецквартала endofquarter',
    (p) => make(p.y, Math.floor((p.mo - 1) / 3) * 3 + 1, 1),
    (p) => { const m = Math.floor((p.mo - 1) / 3) * 3 + 3; return make(p.y, m, daysIn(p.y, m), 23, 59, 59); });
  period('началонедели begofweek|конецнедели endofweek',
    (p, dv) => D(secondsDate(dateSeconds(dv.slice(0, 8) + '000000') - (weekday(dv) - 1) * 86400)),
    (p, dv) => D(secondsDate(dateSeconds(dv.slice(0, 8) + '235959') + (7 - weekday(dv)) * 86400)));
  period('началочаса begofhour|конецчаса endofhour', (p) => make(p.y, p.mo, p.d, p.h), (p) => make(p.y, p.mo, p.d, p.h, 59, 59));
  period('началоминуты begofminute|конецминуты endofminute', (p) => make(p.y, p.mo, p.d, p.h, p.mi), (p) => make(p.y, p.mo, p.d, p.h, p.mi, 59));
  def('местноевремя tolocaltime универсальноевремя touniversaltime', (a) => (isD(a[0]) ? a[0] : null));

  // Conversion to and from XML.
  def('xmlстрока xmlstring', (a) => {
    const x = a[0];
    if (!x) return null;
    if (x.k === 'str') return x;
    if (x.k === 'num') return S(numberOut(x));
    if (x.k === 'bool') return S(x.v ? 'true' : 'false');
    if (x.k === 'undef' || x.k === 'null') return S('');
    if (x.k === 'rec' && x.uuid) return S(x.uuid);
    // A reference by its identifier, a value of an enumeration by its name.
    if (x.k === 'mdenum' && !x.mock) {
      const list = /^(перечисления|enums)\./i.test(x.text), empty = /\.(ПустаяСсылка|EmptyRef)(\(\))?$/i.test(x.text);
      if (list) return S(empty ? '' : x.text.split('.')[2]);
      if (empty) return S('00000000-0000-0000-0000-000000000000');
      const id = /\.([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})$/i.exec(x.text);
      return id ? S(id[1].toLowerCase()) : null;
    }
    if (x.k === 'date') { const d = literalDate(x.v); return S(d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) + 'T' + d.slice(8, 10) + ':' + d.slice(10, 12) + ':' + d.slice(12, 14)); }
    return null;
  });
  const WRONG_XML = { k: 'error', text: 'Ошибка преобразования данных XML' };
  def('xmlзначение xmlvalue', (a) => {
    if (a[0] && ['str', 'num', 'bool', 'date', 'undef'].includes(a[0].k)) return { k: 'error', text: "Несоответствие типов (параметр номер '1')" };
    if (!a[0] || a[0].k !== 'type' || !isS(a[1])) return null;
    const t = a[0].name.toLowerCase(), v = a[1].v.trim();
    if (t === 'строка' || t === 'string') return S(a[1].v);
    if (t === 'число' || t === 'number') { const m = /^[-+]?(?:\d+\.?\d*|\.\d+)/.exec(v); return m ? numberIn(m[0]) : WRONG_XML; }
    if (t === 'булево' || t === 'boolean') return /^(true|1)$/i.test(v) ? B(true) : /^(false|0)$/i.test(v) ? B(false) : WRONG_XML;
    if (t === 'неопределено' || t === 'undefined') return { k: 'undef' };
    if (t === 'дата' || t === 'date') {
      const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2}))?/.exec(v);
      if (!m) return WRONG_XML;
      const d = m[1] + m[2] + m[3] + (m[4] || '00') + (m[5] || '00') + (m[6] || '00');
      if (secondsDate(dateSeconds(d)) !== d) return WRONG_XML;
      // Half a second and more of the fraction is a second.
      return D(/^T?[^.]*\.[5-9]/.test(v.slice(10)) ? secondsDate(dateSeconds(d) + 1) : d);
    }
    return null;
  });

  def('формат format', (a) => formatValue(a[0], a[1]));
  def('числопрописью numberinwords', (a) => (isN(a[0]) ? S(bi_numberInWords(a[0].v, isS(a[1]) ? a[1].v : '', isS(a[2]) ? a[2].v : '')) : null));
  def('представлениепериода periodpresentation', (a) => {
    if (!isD(a[0]) || !isD(a[1])) return null;
    const spec = a[2] && a[2].k === 'str' ? a[2].v : '', from = literalDate(a[0].v), to = literalDate(a[1].v);
    if (bi_periodOptions(spec).error) return { k: 'error', text: 'Ошибка в форматной строке' };
    if (to < from && to !== '00010101000000') {
      const at = (d) => d.slice(6, 8) + '.' + d.slice(4, 6) + '.' + d.slice(0, 4) + ' ' + Number(d.slice(8, 10)) + ':' + d.slice(10, 12) + ':' + d.slice(12, 14);
      return { k: 'error', text: "Недопустимое значение параметра (параметр номер '2') (" + at(to) + ' < ' + at(from) + ')' };
    }
    return S(bi_periodPresentation(a[0].v, a[1].v, spec));
  });
  return fns;
})();

// Names of months and weekdays as Формат and ПредставлениеПериода write them
// (checked against 1C 8.3 through the toolkit, 2026-10-06): a month alone is
// in the nominative (MMMM capitalised), after a day in the genitive; MMM is
// the short form (янв., февр., март, ...), after a day «5 марта», «5 мая».
const BI_MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const BI_MONTHS_OF = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const BI_MONTHS_SHORT = ['янв.', 'февр.', 'март', 'апр.', 'май', 'июнь', 'июль', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
const BI_MONTHS_SHORT_OF = ['янв.', 'февр.', 'марта', 'апр.', 'мая', 'июня', 'июля', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
const BI_WEEKDAYS = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];
const BI_WEEKDAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const BI_NBSP = String.fromCharCode(160);
const bi_cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);

// Формат(Значение, ФорматнаяСтрока) for numbers, dates and Булево; null for
// a value or a parameter it does not know.
export function formatValue(value, spec) {
  if (!value) return null;
  if (spec && spec.k !== 'str' && spec.k !== 'undef') return null;
  const opts = new Map();
  for (const part of bi_splitFormat(spec && spec.k === 'str' ? spec.v : '')) {
    const eq = part.indexOf('=');
    const written = (eq < 0 ? part : part.slice(0, eq)).trim(), key = written.toUpperCase();
    // The names of a number's options are told by their case, those of a date are not.
    if (written !== key && /^(Ч|N)/.test(key)) continue;
    let val = eq < 0 ? '' : part.slice(eq + 1).trim();
    if (/^'.*'$/.test(val) || /^".*"$/.test(val)) val = val.slice(1, -1);
    // ЧН without a value is not given.
    if (key && !(eq < 0 && /^(ЧН|NZ)$/.test(key))) opts.set(BI_ALIAS[key] || key, val);
  }
  const s = (v) => ({ k: 'str', v });
  if (value.k === 'num') return bi_formatNumber(value, opts);
  if (value.k === 'date') return bi_formatDate(value.v, opts);
  const said = bi_language(opts.get('Л'));
  if (!said) return null;
  if (value.k === 'bool' && said !== 'ru') return said === 'de' ? null : s(value.v ? opts.get('БИ') ?? 'Yes' : opts.get('БЛ') ?? 'No');
  if (value.k === 'bool') return s(value.v ? (opts.has('БИ') ? opts.get('БИ') : 'Да') : (opts.has('БЛ') ? opts.get('БЛ') : 'Нет'));
  if (value.k === 'str') return value;
  if (value.k === 'undef' || value.k === 'null') return s('');
  return null;
}

const BI_ALIAS = { ND: 'ЧЦ', NFD: 'ЧДЦ', NS: 'ЧС', NDS: 'ЧРД', NGS: 'ЧРГ', NZ: 'ЧН', NLZ: 'ЧВН', NG: 'ЧГ', NN: 'ЧО', NF: 'ЧФ',
  DF: 'ДФ', DLF: 'ДЛФ', DE: 'ДП', BF: 'БЛ', BT: 'БИ', L: 'Л' };

// Л: Russian, English of the States and of Britain, the numbers of German; one that is no language is the session's;
// null — a language not known here.
function bi_language(l) {
  const [lang, land] = String(l || 'ru').toLowerCase().split('_');
  if (lang === 'ru' || !/^[a-z]{2}$/.test(lang)) return 'ru';
  return lang === 'en' ? (!land || land === 'us' ? 'en' : land === 'gb' ? 'en_gb' : null) : lang === 'de' && (!land || land === 'de') ? 'de' : null;
}

// The parts of a format string: ';' outside quotes.
function bi_splitFormat(text) {
  const out = [];
  let cur = '', quote = '';
  for (const ch of text) {
    if (quote) { if (ch === quote) quote = ''; cur += ch; continue; }
    if (ch === "'" || ch === '"') { quote = ch; cur += ch; continue; }
    if (ch === ';') { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.filter((x) => x.trim());
}

// ЧГ «a,b»: the first group (from the right) of a digits, then groups of b;
// b = 0 repeats a; «a» alone is a single group; «0» or nothing — no groups.
function bi_group(whole, spec, sep) {
  const sizes = String(spec).split(',').map((x) => Number(x.trim()) || 0);
  const first = sizes[0];
  if (!first) return whole;
  const next = sizes.length > 1 ? (sizes[1] || first) : 0;
  const parts = [];
  let rest = whole;
  parts.unshift(rest.slice(-first)); rest = rest.slice(0, -first);
  while (rest && next) { parts.unshift(rest.slice(-next)); rest = rest.slice(0, -next); }
  if (rest) parts.unshift(rest);
  return parts.join(sep);
}

// The number is the decimal (decOf below): Формат(1/3, "ЧДЦ=30") has its 27
// digits and three zeros.
function bi_formatNumber(value, opts) {
  const s = (v) => ({ k: 'str', v });
  const lang = bi_language(opts.get('Л'));
  if (!lang) return null;
  let [d, sc] = decOf(value);
  // ЧС: moved that many digits to the right, or to the left when negative.
  if (opts.has('ЧС')) { const by = Math.trunc(Number(opts.get('ЧС')) || 0); if (by < 0) d *= biPow(-by); else sc += by; }
  // ЧЦ without ЧДЦ is of a whole number.
  const fd = opts.has('ЧДЦ') ? Math.max(0, Number(opts.get('ЧДЦ')) || 0) : opts.has('ЧЦ') ? 0 : null;
  // Zero, or what is rounded to a whole one, is an empty text or ЧН; ЧН given empty shows the zero.
  if ((d === 0n || (fd === 0 && decOf(decRound(decNum(d, sc), 0, 'up'))[0] === 0n)) && !(opts.has('ЧН') && !opts.get('ЧН'))) return s(opts.get('ЧН') || '');
  let x = decNum(d, sc);
  if (fd != null) x = decRound(x, fd, 'up');
  const n = x.d !== undefined ? (x.d < 0n ? -1 : x.d > 0n ? 1 : 0) : Math.sign(x.v);
  const [xd, xs] = decOf(x);
  let [whole, frac = ''] = decText(xd < 0n ? -xd : xd, xs, '.', '').split('.');
  if (fd != null) frac = frac.padEnd(fd, '0').slice(0, fd);
  // ЧЦ: the total digits; a number that does not fit is a row of 9.
  if (opts.has('ЧЦ') && Number(opts.get('ЧЦ')) > 0) {
    const room = Number(opts.get('ЧЦ')) - (fd || 0);
    if (whole.length > room && room >= 0) { whole = '9'.repeat(room); frac = '9'.repeat(fd || 0); }
    if (opts.has('ЧВН')) whole = whole.padStart(room, '0');
  }
  whole = bi_group(whole, opts.has('ЧГ') ? opts.get('ЧГ') : '3,0', opts.get('ЧРГ') || (lang === 'ru' ? BI_NBSP : lang === 'de' ? '.' : ','));
  let text = whole + (frac ? (opts.get('ЧРД') || (/^en/.test(lang) ? '.' : ',')) + frac : '');
  // A negative number rounded to zero has no sign.
  if (n < 0) {
    const mode = opts.get('ЧО') || '1';
    text = mode === '0' ? '(' + text + ')' : mode === '2' ? '- ' + text : mode === '3' ? text + '-' : mode === '4' ? text + ' -' : '-' + text;
  }
  if (opts.has('ЧФ')) text = opts.get('ЧФ').replace(/Ч/g, text);
  return s(text);
}

function bi_formatDate(dv, opts) {
  const s = (v) => ({ k: 'str', v });
  const lang = bi_language(opts.get('Л'));
  if (!lang || lang === 'de') return null;
  const d = literalDate(dv);
  if (/^0+$/.test(d) || d === '00010101000000') return s(opts.get('ДП') ?? '');
  const p = { y: +d.slice(0, 4), mo: +d.slice(4, 6), d: +d.slice(6, 8), h: +d.slice(8, 10), mi: +d.slice(10, 12), s: +d.slice(12, 14) };
  const two = (x) => String(x).padStart(2, '0');
  const dmy = lang === 'en' ? p.mo + '/' + p.d + '/' + p.y : [two(p.d), two(p.mo), String(p.y).padStart(4, '0')].join(lang === 'ru' ? '.' : '/');
  const hms = lang === 'en' ? (p.h % 12 || 12) + ':' + two(p.mi) + ':' + two(p.s) + (p.h < 12 ? ' AM' : ' PM') : (lang === 'ru' ? p.h : two(p.h)) + ':' + two(p.mi) + ':' + two(p.s);
  const long = lang === 'en' ? BI_MONTHS_EN[p.mo - 1] + ' ' + p.d + ', ' + p.y : lang === 'en_gb' ? p.d + ' ' + BI_MONTHS_EN[p.mo - 1] + ' ' + p.y : p.d + ' ' + BI_MONTHS_OF[p.mo - 1] + ' ' + p.y + ' г.';
  if (opts.has('ДФ')) return s(bi_dateByPattern(opts.get('ДФ'), p, lang !== 'ru'));
  switch ((opts.get('ДЛФ') || '').toUpperCase()) {
    case 'Д': case 'D': return s(dmy);
    case 'ДД': case 'DD': return s(long);
    case 'В': case 'T': return s(hms);
    case 'ДВ': case 'DT': return s(dmy + ' ' + hms);
    case 'ДДВ': case 'DDT': return s(long + ' ' + hms);
    case '': return s(dmy + ' ' + hms);
    default: return s(dmy + ' ' + hms);
  }
}

// ДФ: Latin and Russian letters (д d, М M, г y, Ч H, ч h, м m, с s, к q),
// quoted text as is.
const BI_DATE_LETTERS = { д: 'd', М: 'M', г: 'y', Ч: 'H', ч: 'h', м: 'm', с: 's', к: 'q' };
const BI_MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const BI_WEEKDAYS_EN = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
function bi_dateByPattern(pattern, p, english = false) {
  const two = (x) => String(x).padStart(2, '0');
  const w = (new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay() + 6) % 7;
  // Out of quotes, the Russian letters are the Latin ones.
  const latin = pattern.replace(/'[^']*'|"[^"]*"|[дМгЧчмск]/g, (m) => (m.length > 1 ? m : BI_DATE_LETTERS[m]));
  const withDay = /(^|[^d'"])d{1,2}(?!d)/.test(latin.replace(/'[^']*'|"[^"]*"/g, ''));
  const tokens = {
    yyyy: String(p.y).padStart(4, '0'), yyy: String(p.y).padStart(4, '0'), yy: two(p.y % 100), y: two(p.y % 100),
    MMMM: withDay ? BI_MONTHS_OF[p.mo - 1] : bi_cap(BI_MONTHS[p.mo - 1]),
    MMM: (withDay ? BI_MONTHS_SHORT_OF : BI_MONTHS_SHORT)[p.mo - 1], MM: two(p.mo), M: String(p.mo),
    dddd: BI_WEEKDAYS[w], ddd: BI_WEEKDAYS_SHORT[w], dd: two(p.d), d: String(p.d),
    HH: two(p.h), H: String(p.h), hh: two(p.h % 12 || 12), h: String(p.h % 12 || 12),
    mm: two(p.mi), m: String(p.mi), ss: two(p.s), s: String(p.s), tt: p.h < 12 ? 'AM' : 'PM', q: String(Math.floor((p.mo - 1) / 3) + 1),
  };
  if (english) Object.assign(tokens, { MMMM: BI_MONTHS_EN[p.mo - 1], MMM: BI_MONTHS_EN[p.mo - 1].slice(0, 3), dddd: BI_WEEKDAYS_EN[w], ddd: BI_WEEKDAYS_EN[w].slice(0, 3) });
  return latin.replace(/'[^']*'|"[^"]*"|yyyy|yyy|yy|y|MMMM|MMM|MM|M|dddd|ddd|dd|d|HH|H|hh|h|mm|m|ss|s|tt|q/g,
    (m) => (m[0] === "'" || m[0] === '"' ? m.slice(1, -1) : tokens[m]));
}

// ЧислоПрописью in Russian. The subject «рубль, рубля, рублей, м, копейка,
// копейки, копеек, ж, 2» names the whole and the fraction, their genders and
// the fraction's digits; the text is «Слова единица ДД дробная»: an empty
// subject leaves its places blank («Пятнадцать  00 »). ДП=Истина writes the
// fraction in words, НП=Ложь leaves out the whole's name; a negative number
// starts with «-».
const BI_ONES = { м: ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'], ж: ['', 'одна', 'две', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'], с: ['', 'одно', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'] };
const BI_TEENS = ['десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
const BI_TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
const BI_HUNDREDS = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];
const BI_SCALES = [null, ['тысяча', 'тысячи', 'тысяч', 'ж'], ['миллион', 'миллиона', 'миллионов', 'м'], ['миллиард', 'миллиарда', 'миллиардов', 'м'], ['триллион', 'триллиона', 'триллионов', 'м']];

function bi_plural(n, forms) {
  const t = n % 100, o = n % 10;
  return t >= 11 && t <= 19 ? forms[2] : o === 1 ? forms[0] : o >= 2 && o <= 4 ? forms[1] : forms[2];
}

function bi_triad(n, gender) {
  const out = [];
  if (Math.floor(n / 100)) out.push(BI_HUNDREDS[Math.floor(n / 100)]);
  const t = n % 100;
  if (t >= 10 && t < 20) out.push(BI_TEENS[t - 10]);
  else {
    if (Math.floor(t / 10)) out.push(BI_TENS[Math.floor(t / 10)]);
    if (t % 10) out.push(BI_ONES[gender][t % 10]);
  }
  return out;
}

function bi_wholeInWords(n, gender) {
  if (n === 0) return 'ноль';
  const words = [];
  const groups = [];
  for (let x = n; x > 0; x = Math.floor(x / 1000)) groups.push(x % 1000);
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (!g) continue;
    const scale = BI_SCALES[i];
    words.push(...bi_triad(g, scale ? scale[3] : gender));
    if (scale) words.push(bi_plural(g, scale));
  }
  return words.join(' ');
}

function bi_numberInWords(value, format, subject) {
  const opts = new Map(bi_splitFormat(format).map((x) => { const i = x.indexOf('='); return [x.slice(0, i < 0 ? x.length : i).trim().toUpperCase(), i < 0 ? '' : x.slice(i + 1).trim()]; }));
  const p = subject.split(',').map((x) => x.trim());
  while (p.length < 9) p.push('');
  const digits = /^\d+$/.test(p[8]) ? Number(p[8]) : 2;
  const gender = (x) => (x === 'ж' || x === 'с' ? x : 'м');
  // The fraction rounded to its digits first: 1.999 is 2 and 00.
  const scaled = Math.round(Number((Math.abs(value) * Math.pow(10, digits)).toPrecision(15)));
  const whole = Math.floor(scaled / Math.pow(10, digits));
  const frac = scaled - whole * Math.pow(10, digits);
  const name = (n, forms) => (forms[0] ? bi_plural(n, forms) : '');
  let text = bi_cap(bi_wholeInWords(whole, gender(p[3])));
  if (!/^(ложь|false)$/i.test(opts.get('НП') || '')) text += ' ' + name(whole, p.slice(0, 3));
  if (digits > 0) {
    const fracText = /^(истина|true)$/i.test(opts.get('ДП') || '') ? bi_wholeInWords(frac, gender(p[7])) : String(frac).padStart(digits, '0');
    text += ' ' + fracText + ' ' + name(frac, p.slice(4, 7));
  }
  return (value < 0 ? '-' : '') + text;
}

// ПредставлениеПериода in Russian: a whole day «5 марта 2024 г.», a month
// «Март 2024 г.», a quarter «1 квартал 2024 г.», a year «2024 г.», whole
// months «Январь 2024 г. - Июнь 2024 г.», whole days «05.03.2024 - 10.03.2024»,
// else the two moments as Строка() gives them.
// The third parameter: ФП — the period from the year's start as «1 полугодие», «9 месяцев» (off only by
// Ложь; { error } for a number), Л=en — in English.
function bi_periodOptions(spec) {
  const out = { full: false, en: false };
  for (const part of String(spec || '').split(';')) {
    const m = /^\s*([^=\s]+)\s*(?:=\s*(.*?)\s*)?$/.exec(part);
    if (!m) continue;
    const name = m[1].toLowerCase(), value = (m[2] || '').replace(/^['"]|['"]$/g, '').toLowerCase();
    if (/^(фп|fp)$/.test(name) && m[2] !== undefined) { if (/^\d/.test(value)) return { error: true }; out.full = !/^(ложь|false)$/.test(value); }
    else if (/^(л|l)$/.test(name)) out.en = /^en/.test(value);
  }
  return out;
}
export function bi_periodPresentation(from, to, spec = '') {
  const a = literalDate(from), b = literalDate(to), { full, en } = bi_periodOptions(spec);
  const y = +a.slice(0, 4), m = +a.slice(4, 6), by = +b.slice(0, 4), bm = +b.slice(4, 6);
  const day = (d) => d.slice(6, 8) + '.' + d.slice(4, 6) + '.' + d.slice(0, 4);
  const moment = (d) => day(d) + ' ' + Number(d.slice(8, 10)) + ':' + d.slice(10, 12) + ':' + d.slice(12, 14);
  const lastDay = (yy, mm) => String(new Date(Date.UTC(yy, mm, 0)).getUTCDate()).padStart(2, '0');
  const month = (mm, yy) => (en ? BI_MONTHS_EN[mm - 1] + ' ' + yy : bi_cap(BI_MONTHS[mm - 1]) + ' ' + yy + ' г.');
  const year = (yy) => (en ? yy + ' year' : yy + ' г.');
  const quarter = (mm, yy) => (en ? Math.ceil(mm / 3) + ' quarter of ' + yy : Math.ceil(mm / 3) + ' квартал ' + yy + ' г.');
  const oneDay = (d) => {
    const yy = +d.slice(0, 4), mm = +d.slice(4, 6), dd = +d.slice(6, 8);
    if (!en) return dd + ' ' + BI_MONTHS_OF[mm - 1] + ' ' + yy + ' г.';
    return BI_WEEKDAYS_EN[(new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay() + 6) % 7] + ', ' + BI_MONTHS_EN[mm - 1] + ' ' + dd + ', ' + yy;
  };
  // An empty side is open: the other one is the largest period that starts or ends there.
  const none = '00010101000000';
  if (a === none && b === none) return '';
  if (b === none) {
    if (a.slice(8) !== '000000') return moment(a) + ' - ...';
    return (a.slice(4, 8) === '0101' ? year(y) : a.slice(6, 8) !== '01' ? oneDay(a) : (m - 1) % 3 === 0 ? quarter(m, y) : month(m, y)) + ' - ...';
  }
  if (a === none) {
    if (b.slice(8) !== '235959') return '... - ' + moment(b);
    return '... - ' + (b.slice(4, 8) === '1231' ? year(by) : b.slice(6, 8) !== lastDay(by, bm) ? oneDay(b) : bm % 3 === 0 ? quarter(bm, by) : month(bm, by));
  }
  if (a.slice(8) !== '000000' || b.slice(8) !== '235959') return moment(a) + ' - ' + moment(b);
  if (a.slice(0, 8) === b.slice(0, 8)) return oneDay(a);
  if (a.slice(6, 8) === '01' && b.slice(6, 8) === lastDay(by, bm)) {
    if (y === by && m === bm) return month(m, y);
    if (y === by && (m - 1) % 3 === 0 && bm === m + 2) return quarter(m, y);
    if (y === by && m === 1 && bm === 12) return year(y);
    if (full && y === by && m === 1 && bm === 6) return en ? '1-st half year of ' + y : '1 полугодие ' + y + ' г.';
    if (full && y === by && m === 1 && bm === 9) return en ? '9 months of ' + y : '9 месяцев ' + y + ' г.';
    return month(m, y) + ' - ' + month(bm, by);
  }
  return day(a) + ' - ' + day(b);
}

// ДвоичныеДанные: a record with its bytes.
export function binaryValue(bytes) {
  return { k: 'rec', type: 'ДвоичныеДанные', text: 'ДвоичныеДанные', props: new Map(), calls: [], items: [], itemConds: [], bytes };
}

const BI_B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bi_base64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
    out += BI_B64[(n >> 18) & 63] + BI_B64[(n >> 12) & 63] + (i + 1 < bytes.length ? BI_B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? BI_B64[n & 63] : '=');
  }
  return out;
}

function bi_fromBase64(text) {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '');
  const out = [];
  for (let i = 0; i < clean.length; i += 4) {
    const n = (BI_B64.indexOf(clean[i]) << 18) | (BI_B64.indexOf(clean[i + 1]) << 12) | ((BI_B64.indexOf(clean[i + 2]) & 63) << 6) | (BI_B64.indexOf(clean[i + 3]) & 63);
    out.push((n >> 16) & 255);
    if (clean[i + 2]) out.push((n >> 8) & 255);
    if (clean[i + 3]) out.push(n & 255);
  }
  return Uint8Array.from(out);
}

Object.assign(GLOBAL_FUNCTIONS, (() => {
  const S = (v) => ({ k: 'str', v: String(v) });
  const bin = (x) => (x && x.k === 'rec' && x.bytes ? x.bytes : null);
  const utf8 = (x) => new TextEncoder().encode(x);
  const text = (bytes) => new TextDecoder('utf-8').decode(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes);
  const fns = {};
  const def = (names, fn) => { for (const n of names.split(' ')) fns[n] = fn; };
  // Base64 lines break at 64 characters with CR LF, as the platform writes them.
  const lines64 = (bytes) => S(bi_base64(bytes).replace(/(.{64})(?=.)/g, '$1\r\n'));
  def('base64строка base64string', (a) => (bin(a[0]) ? lines64(bin(a[0])) : null));
  def('base64значение base64value', (a) => (a[0] && a[0].k === 'str' ? binaryValue(bi_fromBase64(a[0].v)) : null));
  def('получитьbase64строкуиздвоичныхданных getbase64stringfrombinarydata', (a) => (bin(a[0]) ? lines64(bin(a[0])) : null));
  def('получитьдвоичныеданныеизbase64строки getbinarydatafrombase64string', (a) => (a[0] && a[0].k === 'str' ? binaryValue(bi_fromBase64(a[0].v)) : null));
  def('получитьдвоичныеданныеизстроки getbinarydatafromstring', (a) => (a[0] && a[0].k === 'str' ? binaryValue(utf8(a[0].v)) : null));
  def('получитьстрокуиздвоичныхданных getstringfrombinarydata', (a) => (bin(a[0]) ? S(text(bin(a[0]))) : null));
  def('получитьhexстрокуиздвоичныхданных gethexstringfrombinarydata', (a) => (bin(a[0]) ? S(Array.from(bin(a[0]), (b) => b.toString(16).toUpperCase().padStart(2, '0')).join('')) : null));
  def('получитьдвоичныеданныеизhexстроки getbinarydatafromhexstring', (a) => (a[0] && a[0].k === 'str' && /^([0-9a-f]{2})*$/i.test(a[0].v.replace(/\s/g, ''))
    ? binaryValue(Uint8Array.from(a[0].v.replace(/\s/g, '').match(/../g) || [], (h) => parseInt(h, 16))) : null));
  // The environment of a Windows server.
  def('получитьразделительпути getpathseparator', () => S('\\'));
  def('текущаяуниверсальнаядатавмиллисекундах currentuniversaldateinmilliseconds', () => ({ k: 'num', v: Date.now() + 62135596800000 }));
  def('получитьимявременногофайла gettempfilename', (a) => {
    const ext = a[0] && a[0].k === 'str' && a[0].v ? '.' + a[0].v.replace(/^\./, '') : '.tmp';
    return S('C:\\Users\\User\\AppData\\Local\\Temp\\v8_' +Math.random().toString(16).slice(2, 6).toUpperCase() + '_1' + ext);
  });
  return fns;
})());

// A JSON string as the platform escapes it: " \ CR LF as \" \\ \r \n, other
// control characters (a tab) as \u0009; «/» and letters as they are.
function bi_jsonString(s) {
  s = String(s);
  let i = 0;
  for (const n = s.length; i < n; i++) { const c = s.charCodeAt(i); if (c < 32 || c === 34 || c === 92 || c === 0x2028 || c === 0x2029) break; }
  if (i === s.length) return '"' + s + '"';
  return '"' + s.replace(/[\\"\u0000-\u001f\u2028\u2029]/g, (c) => (c === '"' ? '\\"' : c === '\\' ? '\\\\' : c === '\n' ? '\\n' : c === '\r' ? '\\r'
    : '\\u' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0'))) + '"';
}

// JSON as ЗаписатьJSON writes it. By default a line per value (CR LF), no
// indent; ПараметрыЗаписиJSON (jsonFormat) give the line break (none: no spaces
// either), the indent of each level and \uXXXX for characters beyond ASCII.
export const JSON_DEFAULT = Object.freeze({ nl: '\r\n', indent: '', ascii: false });

// more — what else ПараметрыЗаписиJSON say: quote (of strings), escape (a RegExp of characters as \uXXXX), slash, planes.
export function jsonFormat(nl, indent, ascii, more) { return { nl, indent, ascii, ...more }; }

// A string with characters beyond ASCII as \uXXXX (ЭкранированиеСимволовJSON.СимволыВнеASCII).
function bi_jsonAscii(text) {
  let out = '';
  for (const c of text) {
    for (let i = 0; i < c.length; i++) {
      const code = c.charCodeAt(i);
      out += code > 0x7f ? String.fromCharCode(92) + 'u' + code.toString(16).toUpperCase().padStart(4, '0') : c[i];
    }
  }
  return out;
}

function bi_jsonText(t, fmt) {
  let out = bi_jsonString(t);
  if (fmt.quote) out = fmt.quote + out.slice(1, -1) + fmt.quote;
  if (fmt.escape) out = out[0] + out.slice(1, -1).replace(fmt.escape, (c) => '\\u' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')) + out[0];
  if (fmt.bare) out = out.replace(/\\u202[89]/g, (c, at, all) => (/(?:^|[^\\])(?:\\\\)*$/.test(all.slice(0, at)) ? String.fromCharCode(parseInt(c.slice(2), 16)) : c));
  if (fmt.slash) out = out.replace(/\//g, '\\/');
  if (fmt.planes) out = out.replace(/[\ud800-\udfff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).toUpperCase());
  return fmt.ascii ? bi_jsonAscii(out) : out;
}
export const jsonKey = bi_jsonText;
// A container: its items a line each (indented by the level), or one line without breaks.
function bi_jsonBox(open, close, parts, fmt, depth) {
  if (!parts.length) return open + close;
  if (!fmt.nl) return open + parts.join(',') + close;
  const pad = fmt.indent.repeat(depth + 1);
  return open + fmt.nl + parts.map((p) => pad + p).join(',' + fmt.nl) + fmt.nl + fmt.indent.repeat(depth) + close;
}

// A number as JSON and XML write it: all its digits, no exponent.
export function numberOut(x) {
  if (x.d !== undefined) return decText(x.d, x.s, '.', '');
  const t = String(x.v), n = /e/.test(t) ? decParse(t) : null;
  return n && n.d !== undefined ? decText(n.d, n.s, '.', '') : t;
}
// A number of a text («12», «-0.5», «1.5e3»), no digit of it lost.
export function numberIn(text) {
  const e = /[eE]([-+]?\d+)$/.exec(text);
  return (e && Math.abs(Number(e[1])) > 300) || !/^[-+]?[\d.]+(?:[eE][-+]?\d+)?$/.test(text) ? { k: 'num', v: Number.isFinite(Number(text)) ? Number(text) : 0 } : decParse(text);
}
// JSON.parse with the numbers a double cannot hold kept as their text (JsonNumber).
export class JsonNumber { constructor(text) { this.text = text; } }
const JSON_NUMBER = '\uE000число:';
let JSON_SOURCED = false;
JSON.parse('1', (key, value, context) => { JSON_SOURCED = !!context && context.source === '1'; return value; });
export function jsonParse(text, sourced = JSON_SOURCED) {
  if (!/\d[\d.]{14}|\d[eE]/.test(text)) return JSON.parse(text);
  if (sourced) return JSON.parse(text, (key, value, context) => (typeof value === 'number' ? new JsonNumber(context.source) : value));
  // Node.js below 21 does not give the text of a number: the numbers of a text known to be right go as marked strings.
  JSON.parse(text);
  const marked = text.replace(/"[^"\\]*(?:\\.[^"\\]*)*"|-?\d[\d.eE+-]*/g, (t) => (t[0] === '"' ? t : '"' + JSON_NUMBER + t + '"'));
  return JSON.parse(marked, (key, value) => (typeof value === 'string' && value.startsWith(JSON_NUMBER) ? new JsonNumber(value.slice(JSON_NUMBER.length)) : value));
}

export function jsonOf(v, force, fmt = JSON_DEFAULT, depth = 0) {
  const x = force(v);
  if (!x) return 'null';
  switch (x.k) {
    case 'str': return bi_jsonText(x.v, fmt);
    case 'num': return numberOut(x);
    case 'bool': return x.v ? 'true' : 'false';
    case 'undef': case 'null': return 'null';
    case 'date': { const d = literalDate(x.v); return '"' + d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) + 'T' + d.slice(8, 10) + ':' + d.slice(10, 12) + ':' + d.slice(12, 14) + '"'; }
    case 'array': {
      // A value table and a value list are no JSON (the platform fails on them).
      if (x.valueTable || x.valueList) return null;
      const items = x.items.map((i) => jsonOf(i, force, fmt, depth + 1));
      if (items.includes(null)) return null;
      return bi_jsonBox('[', ']', items, fmt, depth);
    }
    case 'struct': {
      // Every value is written (forced) before a field of no JSON fails the whole.
      const fields = [];
      let failed = false;
      for (const f of mapFields(x)) {
        const value = jsonOf(f.value, force, fmt, depth + 1);
        if (value === null) failed = true;
        else if (!failed) fields.push(bi_jsonText(f.key && f.key.k !== 'str' ? String(f.key.v ?? f.name) : f.name, fmt) + (fmt.nl ? ': ' : ':') + value);
      }
      return failed ? null : bi_jsonBox('{', '}', fields, fmt, depth);
    }
    default: return null;
  }
}

// The module of a dump path as ОписаниеОшибки names it: ОбщийМодуль.Х.Модуль,
// Документ.Х.МодульМенеджера, Документ.Х.Форма.Ф.Форма.
const BI_SINGULAR = { catalogs: 'Справочник', documents: 'Документ', informationregisters: 'РегистрСведений', accumulationregisters: 'РегистрНакопления',
  accountingregisters: 'РегистрБухгалтерии', calculationregisters: 'РегистрРасчета', dataprocessors: 'Обработка', reports: 'Отчет', enums: 'Перечисление',
  chartsofcharacteristictypes: 'ПланВидовХарактеристик', chartsofaccounts: 'ПланСчетов', chartsofcalculationtypes: 'ПланВидовРасчета',
  exchangeplans: 'ПланОбмена', businessprocesses: 'БизнесПроцесс', tasks: 'Задача', documentjournals: 'ЖурналДокументов', constants: 'Константа' };
const BI_MODULE = { managermodule: 'МодульМенеджера', objectmodule: 'МодульОбъекта', recordsetmodule: 'МодульНабораЗаписей', valuemanagermodule: 'МодульМенеджераЗначения', commandmodule: 'МодульКоманды' };

export function moduleTitle(path) {
  const p = String(path || '').split(String.fromCharCode(92)).join('/');
  let m = /(?:^|\/)CommonModules\/([^/]+)\/Ext\/Module\.bsl$/i.exec(p);
  if (m) return 'ОбщийМодуль.' + m[1] + '.Модуль';
  m = /(?:^|\/)CommonForms\/([^/]+)\/Ext\/Form\/Module\.bsl$/i.exec(p);
  if (m) return 'ОбщаяФорма.' + m[1] + '.Форма';
  m = /(?:^|\/)(\w+)\/([^/]+)\/Forms\/([^/]+)\/Ext\/Form\/Module\.bsl$/i.exec(p);
  if (m && BI_SINGULAR[m[1].toLowerCase()]) return BI_SINGULAR[m[1].toLowerCase()] + '.' + m[2] + '.Форма.' + m[3] + '.Форма';
  m = /(?:^|\/)(\w+)\/([^/]+)\/Ext\/(\w+)\.bsl$/i.exec(p);
  if (m && BI_SINGULAR[m[1].toLowerCase()] && BI_MODULE[m[3].toLowerCase()]) return BI_SINGULAR[m[1].toLowerCase()] + '.' + m[2] + '.' + BI_MODULE[m[3].toLowerCase()];
  return '<Неизвестный модуль>';
}

// Numbers of 1C are decimal of any length: sums, differences, products and
// remainders are exact ((1/3)*(1/3) = 0,111111111111111111111111110888888888888888888888888889).
// A quotient is rounded half away from zero; its digits are words of nine
// (1C 8.3.27, 2026-10-06): it keeps fa - fb + len(b) + 2 words after the point,
// fa and fb the words of the fractions of the dividend and the divisor, len(b)
// the words of the divisor from its first word that is not zero to its last
// (1/3 = 0,333333333333333333333333333; 0.1/3 has 36 digits after the point;
// 1/0.3 has 18; 1/0.0000000000000000000000000003 is rounded to 10^9). The
// value keeps all its digits (0.1^3000 * 10^3000 = 1); its text has at most
// 324 digits after the point, the rest cut off.
// A number value may carry d and s — its value is d / 10^s, d a BigInt; one
// without them (a literal, a result of Окр) is read from v.
const BI_TEN = 10n;
const STR_CASELESS = new Intl.Collator('en', { sensitivity: 'accent' });
const BI_MAX_SCALE = 324;
const BI_POWS = [];
const biPow = (n) => n <= BI_MAX_SCALE ? (BI_POWS[n] ??= BI_TEN ** BigInt(n)) : BI_TEN ** BigInt(n);
const BI_POWS2 = [];
const biPow2 = (n) => n <= BI_MAX_SCALE ? (BI_POWS2[n] ??= 2n * biPow(n)) : 2n * biPow(n);
// 10^0..10^22: the powers of ten a double holds exactly.
const NUM_POWS = Array.from({ length: 23 }, (_, i) => Number('1e' + i));
const BI_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
// [d, s] of the literals and other doubles without digits, the last ones read.
const DEC_OF = new Map();

// [d, s] of a number: the value d / 10^s, no trailing zeros in the fraction.
export function decOf(x) {
  if (x.d !== undefined) return [x.d, x.s];
  if (Number.isSafeInteger(x.v)) return [BigInt(x.v), 0];
  let r = DEC_OF.get(x.v);
  if (!r) {
    if (DEC_OF.size >= 4096) DEC_OF.clear();
    DEC_OF.set(x.v, r = Object.freeze(decOfDouble(x.v)));
  }
  return r;
}

function decOfDouble(v) {
  let t = String(v);
  if (/e/i.test(t)) {
    if (Math.abs(v) >= 1e21) return [BigInt(Math.round(v)), 0];
    t = v.toFixed(30);
  }
  const neg = t.startsWith('-');
  const [whole, frac = ''] = t.replace(/^-/, '').split('.');
  const f = frac.replace(/0+$/, '');
  const d = BigInt(whole + f);
  return [neg ? -d : d, f.length];
}

// A number by its text («-12.5», «1.5e+30»), all its digits kept.
export function decParse(text) {
  const [t, e = '0'] = String(text).toLowerCase().split('e'), neg = t.startsWith('-');
  const [whole, frac = ''] = t.replace(/^[-+]/, '').split('.'), f = frac.replace(/0+$/, '');
  let d = BigInt((whole || '0') + f), s = f.length - Number(e);
  if (s < 0) { d *= biPow(-s); s = 0; }
  if (neg) d = -d;
  return s === 0 && d <= BI_SAFE && d >= -BI_SAFE ? { k: 'num', v: Number(d) } : decNum(d, s);
}
// A result of floating point: 15 significant digits.
const decDoubled = (v) => decParse(v.toPrecision(15));

const BI_E9 = 1000000000n;
function biTrim(d, s) {
  if (s === 0 || d % BI_TEN !== 0n) return [d, s];
  // A quotient of whole words (14 / 7 = 2 with 27 zero digits) loses them nine at a time.
  while (s >= 9 && d % BI_E9 === 0n) { d /= BI_E9; s -= 9; }
  while (s > 0 && d % BI_TEN === 0n) { d /= BI_TEN; s--; }
  return [d, s];
}

// A number of a decimal: v the nearest double for the rest of the analysis.
// lazy (the compiled backend): v is left undefined until decValue, the digits decide.
export function decNum(d, s = 0, lazy = false) {
  // Most results end in a digit other than 0: one remainder.
  if (s !== 0 && d % BI_TEN === 0n) [d, s] = biTrim(d, s);
  return { k: 'num', v: lazy ? undefined : decDouble(d, s), d, s };
}

// v of a lazy number, set in place.
export function decValue(x) {
  if (x.v === undefined) x.v = decDouble(x.d, x.s);
  return x;
}

// The nearest double of d / 10^s, as the parse of its text: one division when
// d and 10^s are exact doubles (IEEE rounds the exact quotient), else the parse
// of its digits with the exponent instead of the grouped text.
function decDouble(d, s) {
  if (s === 0) return Number(d);
  if (s <= 22 && d <= BI_SAFE && d >= -BI_SAFE) return Number(d) / NUM_POWS[s];
  if (s <= BI_MAX_SCALE) return Number(d + 'e-' + s);
  return Number(decText(d, s, '.', ''));
}

// The decimal's text: the whole part grouped by sep, the fraction without
// its trailing zeros after point.
export function decText(d, s = 0, point = ',', sep = BI_NBSP) {
  if (s > BI_MAX_SCALE) { d /= biPow(s - BI_MAX_SCALE); s = BI_MAX_SCALE; }
  const neg = d < 0n;
  const a = neg ? -d : d;
  const scale = biPow(s);
  let whole = (a / scale).toString();
  const frac = s ? (a % scale).toString().padStart(s, '0').replace(/0+$/, '') : '';
  if (sep) whole = whole.replace(/\B(?=(\d{3})+$)/g, sep);
  return (neg && (whole !== '0' || frac) ? '-' : '') + whole + (frac ? point + frac : '');
}

// Rounding half away from zero of n / m (BigInt).
function bi_divRound(n, m) {
  const neg = (n < 0n) !== (m < 0n);
  const an = n < 0n ? -n : n, am = m < 0n ? -m : m;
  const q = (an * 2n + am) / (am * 2n);
  return neg ? -q : q;
}

// The number of digits of a ≥ 0 (0 has one), as its text has them, without the text.
function biDigits(a) {
  if (a <= BI_SAFE) {
    const n = Number(a);
    let k = 1;
    while (k < 16 && n >= NUM_POWS[k]) k++;
    return k;
  }
  // Past 2^53 at least 16 digits: the least k with a < 10^k.
  let lo = 16, hi = 32;
  while (a >= biPow(hi)) { lo = hi; hi *= 2; }
  while (lo < hi) { const mid = (lo + hi) >> 1; if (a >= biPow(mid)) lo = mid + 1; else hi = mid; }
  return lo;
}

// Words of nine digits of a decimal d / 10^s: the lowest word's place and the
// number of words from the highest one not zero; places count from the units' word (0),
// the fraction's words are negative.
const biLow = (s) => -Math.ceil(s / 9);
function biLength(d, s) {
  // The highest digit's place: digits before the point are places 0.., after it -1..
  const hiDigit = biDigits(d < 0n ? -d : d) - s - 1;
  const hi = hiDigit >= 0 ? Math.floor(hiDigit / 9) : -Math.ceil(-hiDigit / 9);
  return hi - biLow(s) + 1;
}

function biDivide(x, xs, y, ys, lazy) {
  const loA = biLow(xs), loB = biLow(ys), lenB = biLength(y, ys);
  // The quotient's lowest word, its digits after the point (negative: rounded to 10^-s).
  const s = -9 * (loA - loB - lenB - 2);
  // q = x / 10^xs / (y / 10^ys) * 10^s, rounded half away from zero: (2|n| + |m|) / 2|m|
  // with n = x * 10^e, the doubled power read once.
  const e = s - xs + ys;
  let q;
  if (e >= 0) {
    const m = y < 0n ? -y : y;
    q = ((x < 0n ? -x : x) * biPow2(e) + m) / (m * 2n);
    if ((x < 0n) !== (y < 0n)) q = -q;
  } else q = bi_divRound(x, y * biPow(-e));
  return s >= 0 ? decNum(q, s, lazy) : decNum(q * biPow(-s), 0, lazy);
}

// The digits and the scale of a number (decOf) without a pair: d / 10^s.
const decDigits = (x) => (x.d !== undefined ? x.d : Number.isSafeInteger(x.v) ? BigInt(x.v) : decOf(x)[0]);
const decScale = (x) => (x.d !== undefined ? x.s : Number.isSafeInteger(x.v) ? 0 : decOf(x)[1]);

// + - * / % of two numbers; null for a division by zero. lazy: see decNum.
export function decOp(op, a, b, lazy = false) {
  // Integers whose result is an exact integer: no BigInt (the common case).
  if (a.d === undefined && b.d === undefined && Number.isInteger(a.v) && Number.isInteger(b.v)) {
    const r = op === '+' ? a.v + b.v : op === '-' ? a.v - b.v : op === '*' ? a.v * b.v
      : op === '/' && b.v !== 0 && a.v % b.v === 0 ? a.v / b.v : op === '%' && b.v !== 0 ? a.v % b.v : NaN;
    if (Number.isSafeInteger(r)) return { k: 'num', v: r === 0 ? 0 : r };
  }
  if (op !== '/') {
    const r = decSmallOp(op, a, b);
    if (r !== undefined) return r;
  }
  const x = decDigits(a), xs = decScale(a), y = decDigits(b), ys = decScale(b);
  if (op === '*') return decNum(x * y, xs + ys, lazy);
  if (op === '/') return y === 0n ? null : biDivide(x, xs, y, ys, lazy);
  // Of one scale (a sum of quotients) the digits are added as they are.
  const s = Math.max(xs, ys);
  const X = xs === s ? x : x * biPow(s - xs), Y = ys === s ? y : y * biPow(s - ys);
  // Digits after the point never end in 0 (decNum, literals and Число() trim
  // them): of two scales the sum ends in the finer one's last digit, no trim.
  if (xs !== ys && (op === '+' || op === '-')) {
    const d = op === '+' ? X + Y : X - Y;
    return { k: 'num', v: lazy ? undefined : decDouble(d, s), d, s };
  }
  switch (op) {
    case '+': return decNum(X + Y, s, lazy);
    case '-': return decNum(X - Y, s, lazy);
    case '%': return Y === 0n ? null : decNum(X % Y, s, lazy);
    default: return undefined;
  }
}

// A number whose digits are an exact double (sums of money, quantities):
// true and its n / 10^s in SMALL_N, SMALL_S (s at most 22), read before the next call.
let SMALL_N = 0, SMALL_S = 0;
function decSmall(x) {
  let d, s;
  if (x.d !== undefined) { d = x.d; s = x.s; }
  else if (Number.isSafeInteger(x.v)) { SMALL_N = x.v; SMALL_S = 0; return true; }
  else [d, s] = decOf(x);
  if (s > 22 || d > BI_SAFE || d < -BI_SAFE) return false;
  SMALL_N = Number(d); SMALL_S = s;
  return true;
}

// + - * % of numbers of a few digits in doubles: integers below 2^53 are exact,
// and a result past them goes the BigInt way. The same number as decNum gives;
// undefined when it does not fit.
function decSmallOp(op, a, b) {
  if (!decSmall(a)) return undefined;
  const xn = SMALL_N, xs = SMALL_S;
  if (!decSmall(b)) return undefined;
  const yn = SMALL_N, ys = SMALL_S;
  let r, s;
  if (op === '*') { r = xn * yn; s = xs + ys; }
  else {
    s = Math.max(xs, ys);
    const X = xn * NUM_POWS[s - xs], Y = yn * NUM_POWS[s - ys];
    if (!Number.isSafeInteger(X) || !Number.isSafeInteger(Y)) return undefined;
    if (op === '+') r = X + Y;
    else if (op === '-') r = X - Y;
    else if (op === '%') { if (Y === 0) return null; r = X % Y; }
    else return undefined;
  }
  if (!Number.isSafeInteger(r) || s > 22) return undefined;
  while (s > 0 && r % 10 === 0) { r /= 10; s--; }
  if (r === 0) r = 0;
  return { k: 'num', v: s ? r / NUM_POWS[s] : r, d: BigInt(r), s };
}

export function decCompare(a, b) {
  if (a.d === undefined && b.d === undefined && Number.isSafeInteger(a.v) && Number.isSafeInteger(b.v)) return a.v < b.v ? -1 : a.v > b.v ? 1 : 0;
  if (decSmall(a)) {
    const xn = SMALL_N, xs = SMALL_S;
    if (decSmall(b)) {
      const s = Math.max(xs, SMALL_S);
      const X = xn * NUM_POWS[s - xs], Y = SMALL_N * NUM_POWS[s - SMALL_S];
      if (Number.isSafeInteger(X) && Number.isSafeInteger(Y)) return X < Y ? -1 : X > Y ? 1 : 0;
    }
  }
  const x = decDigits(a), xs = decScale(a), y = decDigits(b), ys = decScale(b);
  const s = Math.max(xs, ys);
  const X = xs === s ? x : x * biPow(s - xs), Y = ys === s ? y : y * biPow(s - ys);
  return X < Y ? -1 : X > Y ? 1 : 0;
}

// A number rounded half away from zero to f digits after the point, its
// magnitude at most of the given digits (КвалификаторыЧисла: 9999999 in
// Число(5, 2) is 999,99; 1C), a negative one 0 when it may not be negative.
export function decQualify(a, digits, f, nonNegative) {
  let [d, s] = decOf(a);
  if (s > f) d = bi_divRound(d, biPow(s - f));
  else d *= biPow(f - s);
  if (digits > 0) {
    const max = biPow(digits) - 1n;
    if (d > max) d = max;
    if (d < -max) d = -max;
  }
  if (nonNegative && d < 0n) d = 0n;
  return decNum(d, f);
}

// A number rounded to digits after the point (before it when negative): half
// away from zero ('up'), half towards it ('down'), or cut ('trunc').
export function decRound(a, digits, mode) {
  const [d, s] = decOf(a);
  if (s <= digits) return a.d !== undefined ? a : decNum(d, s);
  const unit = biPow(s - digits);
  const neg = d < 0n;
  const m = neg ? -d : d;
  let q = m / unit;
  const rest = m % unit;
  if (mode !== 'trunc' && (rest * 2n > unit || (rest * 2n === unit && mode === 'up'))) q += 1n;
  if (neg) q = -q;
  return digits >= 0 ? decNum(q, digits) : decNum(q * biPow(-digits), 0);
}

export function decNeg(a) {
  const [d, s] = decOf(a);
  return { k: 'num', v: a.v === undefined ? undefined : -a.v, d: -d, s };
}

// Regular expressions (bsl-regex.mjs).
Object.assign(GLOBAL_FUNCTIONS, REGEX_FUNCTIONS);
// Buffers, Base64 and Hex forms, encodings (bsl-binary.mjs).
Object.assign(GLOBAL_FUNCTIONS, BINARY_FUNCTIONS);
// СтрокаСЧислом, URL, XML types and characters, JSON dates (bsl-platform.mjs).
Object.assign(GLOBAL_FUNCTIONS, PLATFORM_FUNCTIONS, TITLE_FUNCTIONS);
