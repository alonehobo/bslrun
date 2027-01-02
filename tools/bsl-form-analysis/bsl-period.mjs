// СтандартныйПериод: its dates, its variant and its text, as 1C 8.5.4 gives them (bsl-host.test.mjs).
// The state: from, to — dates; kind — the English name of the variant, Custom by default.
import { hostRec, hSet, hOk } from './bsl-host.mjs';

const PERIOD_KINDS = new Map([['Custom', 'ПроизвольныйПериод'], ['Today', 'Сегодня'], ['Yesterday', 'Вчера'], ['Tomorrow', 'Завтра'], ['ThisWeek', 'ЭтаНеделя'], ['LastWeek', 'ПрошлаяНеделя'], ['ThisMonth', 'ЭтотМесяц'], ['LastMonth', 'ПрошлыйМесяц'], ['NextMonth', 'СледующийМесяц'],
  ['ThisQuarter', 'ЭтотКвартал'], ['LastQuarter', 'ПрошлыйКвартал'], ['ThisYear', 'ЭтотГод'], ['LastYear', 'ПрошлыйГод'], ['FromBeginningOfThisYear', 'СНачалаЭтогоГода'], ['FromBeginningOfThisQuarter', 'СНачалаЭтогоКвартала'], ['FromBeginningOfThisMonth', 'СНачалаЭтогоМесяца'], ['Last7Days', 'Последние7Дней']]);
const PERIOD_EMPTY = '00010101000000';
const periodDate = (v) => ({ k: 'date', v });
/** The first and the last day of a variant, [[year, month, day], …], for a day; null — a variant not known here. */
export function periodDays(kind, y, m, d, week) {
  const q = Math.floor(m / 3) * 3, w = d - week;
  return { Today: [[y, m, d], [y, m, d]], Yesterday: [[y, m, d - 1], [y, m, d - 1]], Tomorrow: [[y, m, d + 1], [y, m, d + 1]], ThisWeek: [[y, m, w], [y, m, w + 6]], LastWeek: [[y, m, w - 7], [y, m, w - 1]], ThisMonth: [[y, m, 1], [y, m + 1, 0]], LastMonth: [[y, m - 1, 1], [y, m, 0]], NextMonth: [[y, m + 1, 1], [y, m + 2, 0]],
    ThisQuarter: [[y, q, 1], [y, q + 3, 0]], LastQuarter: [[y, q - 3, 1], [y, q, 0]], ThisYear: [[y, 0, 1], [y, 12, 0]], LastYear: [[y - 1, 0, 1], [y, 0, 0]], FromBeginningOfThisYear: [[y, 0, 1], [y, m, d]], FromBeginningOfThisMonth: [[y, m, 1], [y, m, d]], FromBeginningOfThisQuarter: [[y, q, 1], [y, m, d]], Last7Days: [[y, m, d - 6], [y, m, d]] }[kind] || null;
}
// The dates of a period: [from, to], null for one not known.
function periodEnds(h, rec) {
  const kind = rec.state.get('kind');
  if (!kind || kind.k !== 'str') return [null, null];
  if (kind.v === 'Custom') return ['from', 'to'].map((k) => { const x = rec.state.get(k); return x && x.k === 'date' ? x.v : null; });
  const now = h.today();
  if (!now || now.k !== 'date') return [null, null];
  const [y, m, d] = [Number(now.v.slice(0, 4)), Number(now.v.slice(4, 6)) - 1, Number(now.v.slice(6, 8))];
  const days = periodDays(kind.v, y, m, d, (new Date(Date.UTC(y, m, d)).getUTCDay() + 6) % 7);
  return days ? days.map((x, i) => new Date(Date.UTC(...x)).toISOString().slice(0, 10).replace(/-/g, '') + (i ? '235959' : '000000')) : [null, null];
}
/** «01.01.2026 - 31.01.2026», the way a report writes a period; null — not known. */
export function periodText(h, rec) {
  const ends = rec.state && rec.host === PERIOD ? periodEnds(h, rec) : [null, null];
  if (ends.includes(null)) return null;
  const [a, b] = ends.map((v) => (v === PERIOD_EMPTY ? '' : v.slice(6, 8) + '.' + v.slice(4, 6) + '.' + v.slice(0, 4)));
  return a || b ? a + ' - ' + b : '';
}
const periodKind = (v) => { const name = v && v.k === 'enum' ? String(v.text).replace(/^.*\./, '').toLowerCase() : ''; const own = [...PERIOD_KINDS].find(([en, ru]) => en.toLowerCase() === name || ru.toLowerCase() === name); return own ? own[0] : null; };
// The first date begins its day, the last one ends it.
const periodEdge = (v, last) => (v && v.k === 'date' ? (v.v === PERIOD_EMPTY ? v : periodDate(v.v.slice(0, 8) + (last ? '235959' : '000000'))) : null);
const PERIOD_PROPS = { 'датаначала': 'from', startdate: 'from', 'датаокончания': 'to', enddate: 'to', 'вариант': 'kind', variant: 'kind' };
export const PERIOD = {
  get(h, rec, l) {
    const p = PERIOD_PROPS[l];
    if (!p) return undefined;
    if (p === 'kind') { const k = rec.state.get('kind'); return k && k.k === 'str' ? { k: 'enum', text: 'ВариантСтандартногоПериода.' + (PERIOD_KINDS.get(k.v) || k.v) } : null; }
    const v = periodEnds(h, rec)[p === 'from' ? 0 : 1];
    return v === null ? null : periodDate(v);
  },
  set(h, rec, l, value) {
    const p = PERIOD_PROPS[l], v = h.force(value);
    if (!p) return false;
    if (p === 'kind') { const kind = periodKind(v); hSet(h, rec, 'kind', kind ? { k: 'str', v: kind } : null); return true; }
    // A date of its own makes the period a custom one; the other date stays.
    const ends = periodEnds(h, rec);
    ['from', 'to'].forEach((k, i) => hSet(h, rec, k, k === p ? periodEdge(v, k === 'to') : ends[i] === null ? null : periodDate(ends[i])));
    hSet(h, rec, 'kind', { k: 'str', v: 'Custom' });
    return true;
  },
  fields: (h, rec) => [['ДатаНачала', PERIOD.get(h, rec, 'датаначала')], ['ДатаОкончания', PERIOD.get(h, rec, 'датаокончания')]],
  filled: (h, rec) => { const ends = periodEnds(h, rec); return ends.includes(null) ? null : ends.some((v) => v !== PERIOD_EMPTY); },
  same: (h, a, b) => { const x = periodEnds(h, a), y = periodEnds(h, b), k = a.state.get('kind'), q = b.state.get('kind'); return x.includes(null) || y.includes(null) || k.k !== 'str' || q.k !== 'str' ? null : k.v === q.v && x[0] === y[0] && x[1] === y[1]; },
};
/** Новый СтандартныйПериод(…): two dates, a variant or nothing. */
export function newPeriod(h, args) {
  const rec = hostRec(h, 'СтандартныйПериод', PERIOD, { from: periodDate(PERIOD_EMPTY), to: periodDate(PERIOD_EMPTY), kind: { k: 'str', v: 'Custom' } });
  const [a, b] = args, put = (k, v) => rec.state.set(k, v || { k: 'unknown', text: 'СтандартныйПериод' });
  if (hOk(a) && a.k === 'enum') { const kind = periodKind(a); put('kind', kind && { k: 'str', v: kind }); } else { if (hOk(a)) put('from', periodEdge(a, false)); if (hOk(b)) put('to', periodEdge(b, true)); }
  rec.sameAs = (other) => (other.host === PERIOD ? PERIOD.same(h, rec, other) : null);
  // Its text: the name of the variant or the dates.
  Object.defineProperty(rec, 'shown', { configurable: true, get() { const k = rec.state.get('kind'); return !k || k.k !== 'str' ? null : k.v === 'Custom' ? periodText(h, rec) : h.text(PERIOD.get(h, rec, 'вариант')); }, set() {} });
  return rec;
}

// СтандартнаяДатаНачала: a date of its own (kind is '') or the beginning of a day, a week, … — this one, the one before or after.
const START_UNITS = { 'дня': 'Day', 'недели': 'Week', 'декады': 'TenDays', 'месяца': 'Month', 'квартала': 'Quarter', 'полугодия': 'HalfYear', 'года': 'Year' };
const START_KIND = /^Начало(Этого|Этой|Прошлого|Прошлой|Следующего|Следующей)(Дня|Недели|Декады|Месяца|Квартала|Полугодия|Года)$/i;
function startDay(h, rec) {
  const kind = rec.state.get('kind'), own = rec.state.get('day');
  if (!kind || kind.k !== 'str') return null;
  if (!kind.v) return own && own.k === 'date' ? own : null;
  const now = h.today(), m = START_KIND.exec(kind.v);
  if (!m || !now || now.k !== 'date') return null;
  const by = /^Эт/i.test(m[1]) ? 0 : /^Пр/i.test(m[1]) ? -1 : 1, unit = START_UNITS[m[2].toLowerCase()];
  const y = Number(now.v.slice(0, 4)), mo = Number(now.v.slice(4, 6)) - 1, d = Number(now.v.slice(6, 8)), week = (new Date(Date.UTC(y, mo, d)).getUTCDay() + 6) % 7;
  const ten = Math.min(2, Math.floor((d - 1) / 10)) + by;
  const at = { Day: [y, mo, d + by], Week: [y, mo, d - week + 7 * by], TenDays: [y, mo + Math.floor(ten / 3), ((ten + 3) % 3) * 10 + 1], Month: [y, mo + by, 1], Quarter: [y, (Math.floor(mo / 3) + by) * 3, 1], HalfYear: [y, (Math.floor(mo / 6) + by) * 6, 1], Year: [y + by, 0, 1] }[unit];
  return periodDate(new Date(Date.UTC(...at)).toISOString().slice(0, 10).replace(/-/g, '') + '000000');
}
const START_ENGLISH = { Day: 'Дня', Week: 'Недели', TenDays: 'Декады', Month: 'Месяца', Quarter: 'Квартала', HalfYear: 'Полугодия', Year: 'Года' };
const startRussian = (name) => { const m = /^BeginningOf(This|Last|Next)(Day|Week|TenDays|Month|Quarter|HalfYear|Year)$/i.exec(name); if (!m) return name;
  const unit = Object.keys(START_ENGLISH).find((k) => k.toLowerCase() === m[2].toLowerCase()), her = unit === 'Week' || unit === 'TenDays';
  return 'Начало' + { this: 'Это', last: 'Прошло', next: 'Следующе' }[m[1].toLowerCase()] + (her ? 'й' : 'го') + START_ENGLISH[unit]; };
const startKind = (v) => { const name = v && v.k === 'enum' ? startRussian(String(v.text).replace(/^.*\./, '')) : ''; return START_KIND.test(name) ? { k: 'str', v: name } : /^(ПроизвольнаяДата|Custom)$/i.test(name) ? { k: 'str', v: '' } : { k: 'unknown', text: 'СтандартнаяДатаНачала' }; };
const START = {
  get(h, rec, l) {
    if (l === 'дата' || l === 'date') return startDay(h, rec);
    if (l !== 'вариант' && l !== 'variant') return undefined;
    const k = rec.state.get('kind');
    return k && k.k === 'str' ? { k: 'enum', text: 'ВариантСтандартнойДатыНачала.' + (k.v || 'ПроизвольнаяДата') } : null;
  },
  set(h, rec, l, value) {
    const v = h.force(value);
    if (l === 'вариант' || l === 'variant') { hSet(h, rec, 'kind', startKind(v)); return true; }
    if (l !== 'дата' && l !== 'date') return false;
    hSet(h, rec, 'day', v.k === 'date' ? v : null);
    hSet(h, rec, 'kind', { k: 'str', v: '' });
    return true;
  },
  fields: (h, rec) => [['Вариант', START.get(h, rec, 'вариант')], ['Дата', startDay(h, rec)]],
};
/** Новый СтандартнаяДатаНачала(…): a date, a variant or nothing. */
export function newStart(h, [a]) {
  const rec = hostRec(h, 'СтандартнаяДатаНачала', START, { day: hOk(a) && a.k === 'date' ? a : periodDate(PERIOD_EMPTY), kind: hOk(a) && a.k !== 'date' ? startKind(a) : { k: 'str', v: '' } });
  rec.sameAs = (other) => { if (other.host !== START) return null; const x = startDay(h, rec), y = startDay(h, other), k = rec.state.get('kind'), q = other.state.get('kind'); return !x || !y ? null : k.v === q.v && x.v === y.v; };
  return rec;
}
