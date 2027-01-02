// ДиаграммаГанта: the points and the series as trees, the values of a point and a series with their intervals and links,
// the intervals of the background, the columns of data, the scale, and its picture for the view of a run. As 1C 8.5.4 gives
// them (bsl-gantt.1c.json). The whole interval found by itself is the current month: 1C counts it over the data only when it draws.
import { hostRec, hostRaw, hRaw, hSet, hKnown, hNum, hStr, hOk } from './bsl-host.mjs';
import { itIsEnum } from './bsl-items.mjs';
import { XML_ESC_ATTR } from './bsl-xml.mjs';

const GN_COLORS = '87 146 239|249 141 82|89 191 102|150 122 160|234 119 119|188 137 38|61 136 169|98 79 188|251 136 205|153 0 92|156 237 115|0 119 55|119 241 217|0 99 155|160 160 160|80 80 80'.split('|').map((c) => c.split(' ').map(Number));
const gnColor = (h, rgb) => h.look('Цвет', rgb.map(hNum));
const gnBad = (h, n) => h.fail(`Недопустимое значение параметра (параметр номер '${n}')`, h.hostNode);
const gnWrong = (h, n) => h.fail(n ? `Несоответствие типов (параметр номер '${n}')` : 'Несоответствие типов', h.hostNode);
const gnIs = (x, host, kind) => !!x && x.k === 'rec' && x.host === host && (!kind || x.gnKind === kind);
const GN_EDGE = 'Индекс находится за границами массива';

// Properties: name, English name, kind (s text, n number, b logical, d date, c colour, f font, l line, e an enumeration, * any,
// with ! read only), what it gives at first: e — the enumeration and its value, c — r,g,b or a colour of the style.
function gnFields(table) {
  const by = new Map(), all = table.split('|').map((line) => { const [ru, en, kind, ...first] = line.trim().split(' '); return { key: ru.toLowerCase(), en: en.toLowerCase(), kind: kind[0], fixed: kind.endsWith('!'), first: first.join(' ') }; });
  for (const d of all) { by.set(d.key, d); by.set(d.en, d); }
  return { all, by };
}
function gnFirst(h, d) {
  switch (d.kind) {
    case 's': return h.str(d.first);
    case 'n': return h.num(Number(d.first || 0));
    case 'b': return h.bool(d.first === '1');
    case 'd': return { k: 'date', v: '00010101000000' };
    case 'c': return !d.first ? h.look('Цвет', []) : /,/.test(d.first) ? gnColor(h, d.first.split(',').map(Number)) : { k: 'enum', text: 'ЦветаСтиля.' + d.first };
    case 'f': return h.look('Шрифт', []);
    case 'l': return h.look('Линия', [{ k: 'enum', text: 'ТипЛинииДиаграммы.Сплошная' }, hNum(1)]);
    case 'r': case 'p': { const r = h.newRec(d.first); r.exactType = true; r.shown = d.first; return r; }
    case 'e': return { k: 'enum', text: d.first };
    default: return h.UNDEF;
  }
}
const gnState = (h, f) => Object.fromEntries(f.all.filter((d) => d.first !== '?').map((d) => [d.key, gnFirst(h, d)]));
function gnPut(h, rec, d, value, name) {
  if (d.fixed) h.fail('Поле объекта недоступно для записи (' + name + ')', h.hostNode);
  let v = value;
  if (value.k !== 'unknown') {
    const k = value.k;
    if (d.kind === 's') { if (k !== 'str') v = k === 'undef' ? h.str('') : h.text(value) == null ? null : h.str(h.text(value)); }
    else if ((d.kind === 'n' && k !== 'num') || (d.kind === 'b' && k !== 'bool') || (d.kind === 'd' && k !== 'date')) { if (k !== 'rec' && k !== 'data') gnWrong(h); v = null; }
    else if (d.kind === 'e' && !itIsEnum(value, d.first.split('.')[0], '[A-Za-z]+')) gnWrong(h);
    else if (d.kind === 'c' && !(k === 'rec' ? value.type === 'Цвет' : k === 'enum' && /^(\w+Цвета|ЦветаСтиля|\w+Colors)\.|^WebЦвета\.|^WindowsЦвета\./i.test(value.text))) gnWrong(h);
    else if (/[flrp]/.test(d.kind) && k !== 'rec' && k !== 'enum') gnWrong(h);
  }
  hSet(h, rec, d.key, v);
  return true;
}
// The behaviour of an object by its fields; more — what it has beside them.
function gnHost(table, more = {}) {
  const f = gnFields(table);
  return {
    ...more,
    closed: true,
    gnFields: f,
    get(h, rec, l) {
      const d = f.by.get(l);
      if (!d) return more.get ? more.get(h, rec, l) : undefined;
      const own = more.get && more.get(h, rec, d.key);
      if (own !== undefined) return own;
      const v = rec.state.get(d.key);
      return !v ? h.UNDEF : v.k === 'unknown' ? null : v;
    },
    set(h, rec, l, value, name) { const d = f.by.get(l); if (!d) return false; gnPut(h, rec, d, value, name); return true; },
  };
}
const gnNew = (h, type, host, state = {}, more = {}) => Object.assign(hostRec(h, type, host, { ...gnState(h, host.gnFields), ...state }), more);
const gnList = (rec) => hRaw(rec, 'list');
// An argument that has to be one of the list: its place there; null — not known.
function gnAt(h, rec, x, kind) {
  const list = gnList(rec);
  if (!list || !x || x.k === 'unknown') return null;
  if (x.k !== 'rec' || (kind && x.gnKind !== kind)) gnWrong(h, 1);
  const i = list.indexOf(x);
  if (i < 0) gnBad(h, 1);
  return i;
}
// What the collections share; they have no index but where byIndex.
function gnCommon(h, rec, l, args, { kind, byIndex, make }) {
  const list = gnList(rec);
  switch (l) {
    case 'количество': case 'count': return list ? h.num(list.length) : null;
    case 'очистить': case 'clear': hSet(h, rec, 'list', hostRaw([])); return h.UNDEF;
    case 'удалить': case 'delete': { const i = gnAt(h, rec, args[0], kind); hSet(h, rec, 'list', i === null ? null : hostRaw(list.filter((x, k) => k !== i))); return h.UNDEF; }
    default:
  }
  if (!byIndex) return undefined;
  switch (l) {
    case 'получить': case 'get': { const x = args[0]; if (!list || !x || x.k !== 'num') return null; return list[x.v] || h.fail(GN_EDGE, h.hostNode); }
    case 'индекс': case 'indexof': { const i = gnAt(h, rec, args[0], kind); return i === null ? null : h.num(i); }
    case 'добавить': case 'add': { const made = make(h, rec, args); hSet(h, rec, 'list', list ? hostRaw([...list, made]) : null); return made; }
    case 'вставить': case 'insert': {
      const at = args[0] && args[0].k === 'num' ? args[0].v : null;
      if (list && at !== null && (at < 0 || at > list.length)) gnBad(h, 1);
      const made = make(h, rec, args.slice(1));
      hSet(h, rec, 'list', list && at !== null ? hostRaw([...list.slice(0, at), made, ...list.slice(at)]) : null);
      return made;
    }
    case 'сдвинуть': case 'move': {
      const i = gnAt(h, rec, args[0], kind), by = args[1] && args[1].k === 'num' ? args[1].v : null;
      if (i === null || by === null) { hSet(h, rec, 'list', null); return h.UNDEF; }
      if (i + by < 0 || i + by >= list.length) return gnBad(h, 2);
      const rest = list.filter((x, k) => k !== i);
      rest.splice(i + by, 0, args[0]);
      hSet(h, rec, 'list', hostRaw(rest));
      return h.UNDEF;
    }
    default: return undefined;
  }
}

// ---------- points and series ----------
const GN_NODE_FIELDS = 'Значение Value *|Текст Text s|Расшифровка Details *|Цвет Color c ?|ДополнительныйЦвет SecondColor c ?|ПриоритетЦвета ColorPriority b|Родитель Parent *!|';
const gnNodeMore = (own) => ({
  get: (h, rec, l) => (l === 'родитель' ? rec.up || h.UNDEF : l === own[0] || l === own[1] ? rec.kids : undefined),
  method(h, rec, l) {
    if (l !== 'уровень' && l !== 'level') return undefined;
    let n = 0;
    for (let x = rec.up; x; x = x.up) n++;
    return h.num(n);
  },
});
const GN_KINDS = {
  point: { type: 'ТочкаДиаграммыГанта', list: 'ТочкиДиаграммыГанта', word: 'Точка', auto: 'автоустановкатекстаточек', host: gnHost(GN_NODE_FIELDS + 'Картинка Picture p Картинка|ЦветТекста TextColor c|ЦветФона BackColor c|Шрифт Font f|Точки Points *!', gnNodeMore(['точки', 'points'])) },
  series: { type: 'СерияДиаграммыГанта', list: 'СерииДиаграммыГанта', word: 'Серия', auto: 'автоустановкатекстасерий', host: gnHost(GN_NODE_FIELDS + 'ЦветШтриховкиМеждуИнтервалами BetweenIntervalsHatchColor c 0,0,0|ШтриховкаМеждуИнтервалами BetweenIntervalsHatch b|ШтриховкаПерекрывающихсяИнтервалов OverlappedIntervalsHatch b|Серии Series *!', gnNodeMore(['серии', 'series'])) },
};
function gnMakeNode(h, holder) {
  const { top, gnKind: kind } = holder, k = GN_KINDS[kind], n = hKnown(top, kind + 's');
  hSet(h, top, kind + 's', n === undefined ? null : hNum(n + 1));
  const auto = top.state.get(k.auto), known = n !== undefined;
  const rec = gnNew(h, k.type, k.host, {
    'текст': !known || auto.k !== 'bool' ? { k: 'unknown', text: 'Текст' } : h.str(auto.v ? k.word + ' ' + (n + 1) : ''),
    'цвет': known ? gnColor(h, GN_COLORS[n % 16]) : { k: 'unknown', text: 'Цвет' }, 'дополнительныйцвет': known ? gnColor(h, GN_COLORS[(n + 1) % 16]) : { k: 'unknown', text: 'Цвет' }, open: h.bool(false),
  }, { gnKind: kind, top, up: holder.up, number: known ? n + 1 : null });
  rec.kids = gnNodes(h, kind, top, rec);
  return rec;
}
const GN_NODES = {
  closed: true,
  outOfRange: GN_EDGE,
  items: (h, rec) => gnList(rec) || null,
  get: (h, rec, l) => (l === 'родитель' || l === 'parent' ? rec.up || h.UNDEF : undefined),
  set(h, rec, l, value, name) { if (l === 'родитель' || l === 'parent') h.fail('Поле объекта недоступно для записи (' + name + ')', h.hostNode); return false; },
  method(h, rec, l, args) {
    const r = gnCommon(h, rec, l, args, { kind: rec.gnKind, byIndex: true, make: gnMakeNode });
    // The numbers begin again when nothing is left.
    if (/^(удалить|delete|очистить|clear)$/.test(l)) { const all = gnAll(rec.top[rec.gnKind]); if (!all || !all.length) hSet(h, rec.top, rec.gnKind + 's', all ? hNum(0) : null); }
    return r;
  },
};
const gnNodes = (h, kind, top, up) => Object.assign(hostRec(h, GN_KINDS[kind].list, GN_NODES, { list: hostRaw([]) }), { gnKind: kind, top, up });
// Every point or series with its level, in the order of the tree; null — not known.
function gnAll(holder, out = [], level = 0) {
  const list = gnList(holder);
  if (!list) return null;
  for (const x of list) { out.push([x, level]); if (!gnAll(x.kids, out, level + 1)) return null; }
  return out;
}
const gnSame = (h, a, b) => { if (!a || !b || a.k === 'unknown' || b.k === 'unknown') return null; if (a === b) return true; if (a.k !== b.k) return false; const x = h.orderKey(a), y = h.orderKey(b); return x == null || y == null ? null : x === y; };
// УстановитьТочку, УстановитьСерию: the one of the value wherever it stands, a new one else.
function gnSetNode(h, rec, kind, args) {
  const holder = rec[kind], find = (v) => {
    const all = gnAll(holder);
    if (!all) return null;
    for (const [x] of all) { const same = gnSame(h, x.state.get('значение'), v); if (same === null) return null; if (same) return x; }
    return undefined;
  };
  const was = find(args[0] || h.UNDEF);
  if (was === null) { hSet(h, holder, 'list', null); return null; }
  if (was) return was;
  const up = hOk(args[1]) ? find(args[1]) : undefined, to = up ? up.kids : holder;
  if (up === null) { hSet(h, holder, 'list', null); return null; }
  const made = gnMakeNode(h, to);
  hSet(h, made, 'значение', args[0] || h.UNDEF);
  hSet(h, to, 'list', hostRaw([...gnList(to), made]));
  return made;
}
// A point or a series given to the diagram; null — not known.
function gnOwn(h, rec, x, kind, n) {
  if (!x || x.k === 'unknown') return null;
  if (!gnIs(x, GN_KINDS[kind].host)) return gnWrong(h, n);
  const all = gnAll(rec[kind]);
  return !all ? null : all.some(([y]) => y === x) ? x : gnBad(h, n);
}

// ---------- values, intervals, links ----------
const gnId = (h, type, text) => Object.assign(hostRec(h, type, { closed: true }, {}), { shown: String(text) });
const gnIdentity = (h, rec, type, number) => (number == null ? null : (rec.identity ||= Object.assign(gnId(h, type, number), { gnOf: rec })));
const GN_LINK = gnHost('Начало Begin *!|Конец End *!|ТипСвязи LinkType e ТипСвязиДиаграммыГанта.КонецНачало|Цвет Color c');
const GN_INTERVAL = gnHost('Начало Begin d|Конец End d|Текст Text s|Расшифровка Details *|Цвет Color c|ЦветТекста TextColor c|Значение Value *!|Идентификатор ID *!', {
  items: (h, rec) => gnList(rec) || null,
  noIndex: true,
  get: (h, rec, l) => (l === 'значение' ? rec.value : l === 'идентификатор' ? gnIdentity(h, rec, 'ИдентификаторИнтервалаДиаграммыГанта', rec.number) : undefined),
  method(h, rec, l, args) {
    const list = gnList(rec);
    if (l !== 'добавить' && l !== 'add') {
      const r = gnCommon(h, rec, l, args, {});
      if (/^(удалить|delete|очистить|clear)$/.test(l) && list) gnUnlink(h, rec.value.top, (x) => list.includes(x) && !(gnList(rec) || []).includes(x));
      return r;
    }
    const to = args[0];
    if (!to || to.k === 'unknown') return null;
    if (!gnIs(to, GN_INTERVAL)) gnWrong(h, 1);
    if (to === rec || to.value.top !== rec.value.top) gnBad(h, 1);
    const link = gnNew(h, 'СвязьДиаграммыГанта', GN_LINK, { 'начало': rec, 'конец': to });
    // Both ends have it.
    for (const x of [rec, to]) { const links = gnList(x); hSet(h, x, 'list', links ? hostRaw([...links, link]) : null); }
    return link;
  },
});
// A link that is no more leaves both its ends.
function gnUnlink(h, top, gone) {
  for (const v of hRaw(top, 'values') || []) for (const i of gnList(v) || []) {
    const links = gnList(i);
    if (links && links.some(gone)) hSet(h, i, 'list', hostRaw(links.filter((x) => !gone(x))));
  }
}
const GN_VALUE = gnHost('Текст Text s|Расшифровка Details *|Редактирование Edit b|Цвет Color c|ДополнительныйЦвет SecondColor c|ЦветТекста TextColor c|ЦветФона BackColor c|Точка Point *!|Серия Series *!|Данные Data *!|Идентификатор ID *!', {
  items: (h, rec) => gnList(rec) || null,
  noIndex: true,
  get: (h, rec, l) => (l === 'точка' ? rec.point : l === 'серия' ? rec.series : l === 'данные' ? rec.data : l === 'идентификатор' ? gnIdentity(h, rec, 'ИдентификаторЗначенияДиаграммыГанта', rec.point.number && rec.series.number ? rec.point.number * 4294967296 + rec.series.number : null) : undefined),
  method(h, rec, l, args) {
    const list = gnList(rec);
    if (l === 'добавить' || l === 'add') {
      const n = hKnown(rec.top, 'intervals');
      hSet(h, rec.top, 'intervals', n === undefined ? null : hNum(n + 1));
      const made = gnNew(h, 'ИнтервалДиаграммыГанта', GN_INTERVAL, { list: hostRaw([]) }, { value: rec, number: n === undefined ? null : n + 1 });
      hSet(h, rec, 'list', list ? hostRaw([...list, made]) : null);
      return made;
    }
    const r = gnCommon(h, rec, l, args, {});
    if (/^(удалить|delete|очистить|clear)$/.test(l) && list) { const gone = list.filter((x) => !(gnList(rec) || []).includes(x)); gnUnlink(h, rec.top, (x) => gone.includes(x.state.get('начало')) || gone.includes(x.state.get('конец'))); }
    return r;
  },
});
const GN_DATA = {
  closed: true,
  outOfRange: GN_EDGE,
  items: (h, rec) => { const list = gnList(rec.top.columns); return list ? list.map((c) => rec.state.get(c.key) || h.emptyOf(c.types) || { k: 'unknown', text: 'Данные.' + c.name }) : null; },
  get(h, rec, l) { const list = gnList(rec.top.columns); if (!list) return null; const c = list.find((x) => x.name.toLowerCase() === l); return c ? rec.state.get(c.key) || h.emptyOf(c.types) : undefined; },
  set(h, rec, l, value) { const list = gnList(rec.top.columns), c = list && list.find((x) => x.name.toLowerCase() === l); if (!c) return !list; hSet(h, rec, c.key, value.k === 'unknown' ? null : h.adjust(c.types, value)); return true; },
  method(h, rec, l, args) {
    const all = gnList(rec.top.columns), c = all && args[0] && args[0].k === 'num' ? all[args[0].v] || h.fail(GN_EDGE, h.hostNode) : null;
    if (/^(получить|get)$/.test(l)) return c && (rec.state.get(c.key) || h.emptyOf(c.types));
    if (/^(установить|set)$/.test(l)) { if (!c) return null; hSet(h, rec, c.key, h.adjust(c.types, args[1] || h.UNDEF)); return h.UNDEF; }
    return undefined;
  },
};
const GN_COLUMN = gnHost('Имя Name s|Заголовок Title s|ТипЗначения ValueType *!');
const GN_COLUMNS = {
  closed: true,
  outOfRange: GN_EDGE,
  items: (h, rec) => gnList(rec) || null,
  get: (h, rec, l) => { const list = gnList(rec); return list ? list.find((c) => c.name.toLowerCase() === l) : null; },
  method(h, rec, l, args) {
    if (l === 'найти' || l === 'find') { const list = gnList(rec), name = hStr(args[0]); return !list || name == null ? null : list.find((c) => c.name.toLowerCase() === name.toLowerCase()) || h.UNDEF; }
    return gnCommon(h, rec, l, args, { byIndex: true, make: gnMakeColumn });
  },
};
let gnLast = 0;
function gnMakeColumn(h, rec, [name, types, title]) {
  const t = hStr(name), td = types && types.k === 'typedesc' ? types : { k: 'typedesc', types: [], text: '' };
  return Object.assign(gnNew(h, 'КолонкаДанныхДиаграммыГанта', GN_COLUMN, { 'имя': h.str(t || ''), 'заголовок': hOk(title) ? title : h.str(t || ''), 'типзначения': td }), { name: t || '', key: 'col' + ++gnLast, types: td });
}

// ---------- the scale and the background ----------
const GN_LABELS = { closed: true, items: (h, rec) => gnList(rec) || null, method: (h, rec, l, args) => (/^(количество|count|очистить|clear)$/.test(l) ? gnCommon(h, rec, l, args, {}) : null) };
const GN_TICK = gnHost('Видимость Visible b 1|Единица Unit e ТипЕдиницыШкалыВремени.День|Кратность Repetition n 1|Формат Format s|ЦветЛиний LineColor c 192,192,192|ЦветТекста TextColor c|ЦветФона BackColor c|ЛинииДелений PointLines l|ОтображатьПериодическиеМетки ShowPeriodicalLabels b 1|ФорматДня DayFormat e ФорматДняШкалыВремени.ДеньМесяцаДеньНедели|Метки Labels *!', { get: (h, rec, l) => (l === 'метки' ? rec.labels : undefined) });
const gnTick = (h) => gnNew(h, 'ЭлементШкалыВремени', GN_TICK, {}, { labels: Object.assign(hostRec(h, 'МеткиЭлементаШкалыВремени', GN_LABELS, { list: hostRaw([]) }), { shown: 'Нет меток' }) });
const GN_TICKS = {
  closed: true,
  outOfRange: GN_EDGE,
  items: (h, rec) => gnList(rec) || null,
  method(h, rec, l, args) {
    if (l === 'очистить' || l === 'clear') return undefined;
    // The last one stays.
    if (/^(удалить|delete)$/.test(l) && (gnList(rec) || []).length === 1) { gnAt(h, rec, args[0]); return h.UNDEF; }
    return gnCommon(h, rec, l, args, { byIndex: true, make: gnTick });
  },
};
const GN_SCALE = gnHost('Положение Location e ПоложениеШкалыВремени.Верх|ПрозрачныйФон Transparent b|ЦветТекста TextColor c ЦветТекстаФормы|ЦветФона BackColor c ЦветФонаПоля|Элементы Items *!', { get: (h, rec, l) => (l === 'элементы' ? rec.ticks : undefined) });
const GN_BAND = gnHost('Начало Begin d|Конец End d|Цвет Color c 250,240,230');
const GN_BANDS = {
  closed: true,
  noIndex: true,
  items: (h, rec) => gnList(rec) || null,
  method(h, rec, l, args) {
    if (l !== 'добавить' && l !== 'add') return gnCommon(h, rec, l, args, {});
    if (args.length < 2) h.fail('Недостаточно фактических параметров', h.hostNode);
    const dates = args.slice(0, 2).map((x, i) => (x.k === 'date' ? x : ['str', 'num', 'bool', 'undef'].includes(x.k) ? gnWrong(h, i + 1) : { k: 'unknown', text: 'Дата' }));
    const made = gnNew(h, 'ИнтервалФонаДиаграммыГанта', GN_BAND, { 'начало': dates[0], 'конец': dates[1] }), list = gnList(rec);
    hSet(h, rec, 'list', list ? hostRaw([...list, made]) : null);
    return made;
  },
};
const GN_BOX = (place, far) => `Расположение Placement e ${place}.Авто|ПрозрачныйФон Transparent b ${far}|Рамка Border r Рамка|ЦветРамки BorderColor c ЦветРамки|ЦветТекста TextColor c ЦветТекстаФормы|Шрифт Font f|`;
const GN_PLOT = gnHost(GN_BOX('РасположениеОбластиПостроенияДиаграммы', '') + 'Верх Top n 0|Лево Left n 0|Низ Bottom n 1|Право Right n 0.83|Заголовок Title s|ЛинииСвязей LinkLines l|ЛинииШкалы ScaleLines l|ОтображатьДанные ShowData e ОтображениеВДиаграммеГанта.Авто|ОтображатьТекстТочек ShowPointsText e ОтображениеВДиаграммеГанта.Авто|РазмещениеТекста TextPlacement e ТипРазмещенияТекстаДиаграммыГанта.Авто|ЦветЗаГраницейПолногоИнтервала OutboundWholeIntervalColor c 255,255,255|ЦветЛинийСвязей LinkLinesColor c 85,85,85|ЦветФона BackColor c 255,255,255|ЦветШкалы ScaleColor c|ШкалаВремени TimeScale *!', { get: (h, rec, l) => (l === 'шкалавремени' ? rec.scale : undefined) });
const GN_TITLE = gnHost(GN_BOX('РасположениеОбластиЗаголовкаДиаграммы', '1') + 'Верх Top n 0|Лево Left n 0.83|Низ Bottom n 0.08|Право Right n 1|Текст Text s|ЦветФона BackColor c ЦветФонаФормы');
const GN_LEGEND = gnHost(GN_BOX('РасположениеЛегендыДиаграммы', '1') + 'Верх Top n 0.08|Лево Left n 0.83|Низ Bottom n 1|Право Right n 1|Прокрутка Scrolling b 1|ЦветФона BackColor c ЦветФонаФормы');

// ---------- the diagram ----------
const GN_PARTS = { 'точки': 'point', points: 'point', 'серии': 'series', series: 'series', 'интервалыфона': 'bands', backgroundintervals: 'bands', 'колонкиданных': 'columns', datacolumns: 'columns', 'областьпостроения': 'plot', plotarea: 'plot', 'областьзаголовка': 'title', titlearea: 'title', 'областьлегенды': 'legend', legendarea: 'legend' };
const GN_FIELDS = `АвтоОпределениеПолногоИнтервала AutoDetectWholeInterval b 1|АвтоУстановкаТекстаСерий AutoSeriesText b 1|АвтоУстановкаТекстаТочек AutoPointText b 1|ВертикальнаяПрокрутка VerticalScroll b 1
ЕдиницаПериодическогоВарианта PeriodicVariantUnit e ТипЕдиницыШкалыВремени.Месяц|КратностьПериодическогоВарианта PeriodicVariantRepetition n 1|НачалоПолногоИнтервала BeginOfWholeInterval d! ?|КонецПолногоИнтервала EndOfWholeInterval d! ?
НачальнаяГраницаРедактированияИнтервала IntervalEditBeginBorder *|КонечнаяГраницаРедактированияИнтервала IntervalEditEndBorder *|ШагРедактированияИнтервала IntervalEditStep e ШагРедактированияИнтервалаДиаграммыГанта.Авто
Обновление RefreshEnabled b 1|Окантовка Outline b|ОтображатьПустыеЗначения ShowEmptyValues b 1|ОтображениеИнтервала IntervalRepresentation e ОтображениеИнтервалаДиаграммыГанта.Плоский
ОтображениеТекстаЗначения ValueTextRepresentation e ОтображениеТекстаЗначенияДиаграммыГанта.НеОтображать|ОтображениеТекстаИнтервала IntervalTextRepresentation e ОтображениеТекстаИнтервалаДиаграммыГанта.Авто
ПоддержкаМасштаба ScaleKeeping e ПоддержкаМасштабаДиаграммыГанта.ВсеДанные|ПрозрачныйФон Transparent b|Рамка Border r Рамка|РастягиваниеПоВертикали VerticalStretch e РастягиваниеПоВертикалиДиаграммыГанта.НеРастягивать|ЦветРамки BorderColor c ЦветРамки|ЦветФона BackColor c ЦветФонаФормы`.replace(/\n/g, '|');
function gnExpand(h, rec, kind, l, args) {
  const node = gnOwn(h, rec, args[0], kind, 1);
  if (!node) return null;
  if (/^(развернута|pointexp|seriesexp)/.test(l)) { const v = hKnown(node, 'open'); return v === undefined ? null : h.bool(v); }
  if (args.length < 2) h.fail('Недостаточно фактических параметров', h.hostNode);
  const open = /^(развернуть|expand)/.test(l), deep = args[1].k === 'bool' ? args[1].v : null;
  hSet(h, node, 'open', h.bool(open));
  if (deep !== false) for (const [x] of gnAll(node.kids) || []) hSet(h, x, 'open', deep ? h.bool(open) : null);
  return h.UNDEF;
}
const GN_DIAGRAM = gnHost(GN_FIELDS, {
  get(h, rec, l) {
    if (Object.hasOwn(GN_PARTS, l)) return rec[GN_PARTS[l]];
    if (!/^(начало|конец)полногоинтервала$/.test(l) || rec.state.has(l)) return undefined;
    const now = h.today();
    return now && now.k === 'date' ? { k: 'date', v: new Date(Date.UTC(Number(now.v.slice(0, 4)), Number(now.v.slice(4, 6)) - (l[0] === 'н' ? 1 : 0), 1)).toISOString().slice(0, 10).replace(/-/g, '') + '000000' } : null;
  },
  method(h, rec, l, args) {
    switch (l) {
      case 'установитьточку': case 'setpoint': return gnSetNode(h, rec, 'point', args);
      case 'установитьсерию': case 'setseries': return gnSetNode(h, rec, 'series', args);
      case 'получитьзначение': case 'getvalue': {
        const point = gnOwn(h, rec, args[0], 'point', 1), series = gnOwn(h, rec, args[1], 'series', 2), all = hRaw(rec, 'values');
        if (!point || !series || !all) return null;
        const was = all.find((v) => v.point === point && v.series === series);
        if (was) return was;
        const made = gnNew(h, 'ЗначениеДиаграммыГанта', GN_VALUE, { list: hostRaw([]) }, { point, series, top: rec });
        made.data = Object.assign(hostRec(h, 'ДанныеЗначенияДиаграммыГанта', GN_DATA, {}), { top: rec });
        hSet(h, rec, 'values', hostRaw([...all, made]));
        return made;
      }
      case 'найтизначениепоидентификатору': case 'findvaluebyid': case 'найтиинтервалпоидентификатору': case 'findintervalbyid': {
        const x = args[0], host = /значение|value/.test(l) ? GN_VALUE : GN_INTERVAL;
        if (!x || x.k === 'unknown') return null;
        if (!x.gnOf || x.gnOf.host !== host) return gnWrong(h, 1);
        const values = hRaw(rec, 'values');
        return !values ? null : values.some((v) => v === x.gnOf || (gnList(v) || []).includes(x.gnOf)) ? x.gnOf : h.UNDEF;
      }
      case 'установитьполныйинтервал': case 'setwholeinterval': {
        const auto = hKnown(rec, 'автоопределениеполногоинтервала'), [a, b] = args;
        if (auto) h.fail('Установлено автоматическое определение полного интервала', h.hostNode);
        [a, b].forEach((x, i) => { if (x && ['str', 'num', 'bool', 'undef'].includes(x.k)) gnWrong(h, i + 1); });
        const known = auto === false && a && b && a.k === 'date' && b.k === 'date';
        if (known && a.v > b.v) gnBad(h, 2);
        hSet(h, rec, 'началополногоинтервала', known ? a : null);
        hSet(h, rec, 'конецполногоинтервала', known ? b : null);
        return h.UNDEF;
      }
      case 'очистить': case 'clear': for (const k of ['point', 'series']) { hSet(h, rec[k], 'list', hostRaw([])); hSet(h, rec, k + 's', hNum(0)); } hSet(h, rec, 'values', hostRaw([])); return h.UNDEF;
      case 'показатьуровеньточек': case 'showpointlevel': case 'показатьуровеньсерий': case 'showserieslevel': {
        const all = gnAll(rec[/точек|point/.test(l) ? 'point' : 'series']), n = args[0] && args[0].k === 'num' ? args[0].v : null;
        for (const [x, level] of all || []) hSet(h, x, 'open', n === null ? null : h.bool(!n || level < n - 1));
        return h.UNDEF;
      }
      case 'получитькартинку': case 'getpicture': { const r = h.newRec('Картинка'); r.exactType = true; return r; }
      default: return /точк|point/.test(l) ? (/^(развернут|свернуть|expand|collapse|pointexp)/.test(l) ? gnExpand(h, rec, 'point', l, args) : undefined) : /^(развернут|свернуть|expand|collapse|seriesexp)/.test(l) ? gnExpand(h, rec, 'series', l, args) : undefined;
    }
  },
  describe: (h, rec) => { const g = gnModel(h, rec); return g ? { type: 'gantt', gantt: g, text: gnText(g) } : { unknown: true, type: 'gantt' }; },
});
/** Новый ДиаграммаГанта. */
export function newGantt(h) {
  const rec = gnNew(h, 'ДиаграммаГанта', GN_DIAGRAM, { values: hostRaw([]), points: hNum(0), seriess: hNum(0), intervals: hNum(0) });
  rec.point = gnNodes(h, 'point', rec, null);
  rec.series = gnNodes(h, 'series', rec, null);
  rec.bands = hostRec(h, 'ИнтервалыФонаДиаграммыГанта', GN_BANDS, { list: hostRaw([]) });
  rec.columns = hostRec(h, 'КолонкиДанныхДиаграммыГанта', GN_COLUMNS, { list: hostRaw([]) });
  rec.plot = gnNew(h, 'ОбластьПостроенияДиаграммыГанта', GN_PLOT);
  rec.plot.scale = gnNew(h, 'ШкалаВремени', GN_SCALE);
  rec.plot.scale.ticks = hostRec(h, 'ЭлементыШкалыВремени', GN_TICKS, { list: hostRaw([gnTick(h)]) });
  rec.title = gnNew(h, 'ОбластьЗаголовкаДиаграммыГанта', GN_TITLE);
  rec.legend = gnNew(h, 'ОбластьЛегендыДиаграммыГанта', GN_LEGEND);
  return rec;
}

// ---------- the view ----------
const gnWords = (rec) => { const v = rec.state.get('текст'); return v && v.k === 'str' ? v.v : '?'; };
// What to draw: { title, points: [{ text, level }], series: [{ text, color }], bars: [{ point, series, from, to, text, color }], bands }.
function gnModel(h, rec) {
  const points = gnAll(rec.point), series = gnAll(rec.series), values = hRaw(rec, 'values');
  if (!points || !series || !values) return null;
  const rgb = (x) => h.lookPart('ЦветФона', x);
  const date = (x, k) => { const v = x.state.get(k); return v && v.k === 'date' ? v.v : null; };
  const bars = [];
  for (const v of values) {
    const point = points.findIndex(([x]) => x === v.point), s = series.findIndex(([x]) => x === v.series), list = gnList(v);
    if (!list) return null;
    if (point >= 0 && s >= 0) for (const i of list) bars.push({ point, series: s, from: date(i, 'начало'), to: date(i, 'конец'), text: gnWords(i) || gnWords(v), color: rgb(i.state.get('цвет')) || rgb(v.state.get('цвет')) });
  }
  return { title: gnWords(rec.title), points: points.map(([x, level]) => ({ text: gnWords(x), level, color: rgb(x.state.get('цвет')) })), series: series.map(([x]) => ({ text: gnWords(x), color: rgb(x.state.get('цвет')) })), bars, bands: (gnList(rec.bands) || []).map((b) => ({ from: date(b, 'начало'), to: date(b, 'конец'), color: rgb(b.state.get('цвет')) })) };
}
const gnDay = (d) => (d ? d.slice(6, 8) + '.' + d.slice(4, 6) + '.' + d.slice(0, 4) + (d.slice(8) === '000000' ? '' : ' ' + d.slice(8, 10) + ':' + d.slice(10, 12)) : '?');
const gnText = (g) => 'Диаграмма Ганта' + (g.title ? ': ' + g.title : '') + g.points.map((p, n) => '\n' + '  '.repeat(p.level) + p.text + g.bars.filter((b) => b.point === n).map((b) => `\n${'  '.repeat(p.level + 1)}${g.series[b.series].text}: ${gnDay(b.from)} – ${gnDay(b.to)}${b.text ? ' ' + b.text : ''}`).join('')).join('');
const gnTime = (d) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(8, 10), +d.slice(10, 12), +d.slice(12, 14));
const GN_MONTHS = 'янв фев мар апр май июн июл авг сен окт ноя дек'.split(' ');
// The divisions of the scale: whole hours, days, months or years, a dozen of them at most.
function gnTicksOf(a, b) {
  const hour = 3600000, day = 24 * hour, span = b - a, out = [], two = (n) => String(n).padStart(2, '0');
  const step = [hour, 3 * hour, 6 * hour, 12 * hour, day, 2 * day, 7 * day, 14 * day].find((s) => span / s <= 14);
  // Weeks begin on Monday.
  const shift = step >= 7 * day ? 4 * day : 0;
  if (step) { for (let t = Math.ceil((a - shift) / step) * step + shift; t <= b; t += step) { const d = new Date(t); out.push([t, step < day && d.getUTCHours() ? two(d.getUTCHours()) + ':00' : two(d.getUTCDate()) + '.' + two(d.getUTCMonth() + 1)]); } return out; }
  const months = [1, 3, 6, 12, 24, 60, 120].find((m) => span / (m * 30.4 * day) <= 14) || 600, from = new Date(a);
  for (let m = Math.ceil((from.getUTCFullYear() * 12 + from.getUTCMonth()) / months) * months; ; m += months) {
    const t = Date.UTC(Math.floor(m / 12), m % 12, 1);
    if (t > b) return out;
    if (t >= a) out.push([t, m % 12 && months < 12 ? GN_MONTHS[m % 12] : String(Math.floor(m / 12))]);
  }
}
/** The diagram of a run as SVG. color(c) — a colour of an appearance as CSS writes it. */
export function ganttSvg(g, { color: css = (c) => c } = {}) {
  const esc = XML_ESC_ATTR, cut = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t), bars = g.bars.filter((b) => b.from && b.to && b.from < b.to && b.from > '0002');
  if (!g.points.length) return '<p class="empty">Точек нет</p>';
  const left = Math.min(260, 24 + Math.max(...g.points.map((p) => p.level * 14 + Math.min(p.text.length, 34) * 6.6))), width = 620, row = 26, top = (g.title ? 24 : 0) + 22, legend = Math.ceil(g.series.length / 4) * 20;
  const h = top + g.points.length * row, all = left + width + 12, line = (x1, y1, x2, y2) => `<line class="ch-grid" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  const name = (g.title ? g.title + ': ' : 'Диаграмма Ганта: ') + g.points.map((p) => p.text).slice(0, 12).join(', ');
  let out = `<svg class="ch" role="img" aria-label="${esc(name)}" viewBox="0 0 ${all} ${h + legend + 10}" width="${all}" height="${h + legend + 10}">`;
  if (g.title) out += `<text x="${all / 2}" y="15" text-anchor="middle" font-weight="bold">${esc(g.title)}</text>`;
  const min = bars.length ? Math.min(...bars.map((b) => gnTime(b.from))) : 0, max = bars.length ? Math.max(...bars.map((b) => gnTime(b.to))) : 1;
  const x = (t) => Math.round((left + ((t - min) / (max - min)) * width) * 10) / 10, color = (b) => css(b.color || g.series[b.series].color) || '#5792ef';
  for (const b of g.bands) if (bars.length && b.from && b.to) { const [f, t] = [Math.max(min, gnTime(b.from)), Math.min(max, gnTime(b.to))]; if (f < t) out += `<rect x="${x(f)}" y="${top}" width="${x(t) - x(f)}" height="${h - top}" fill="${css(b.color) || '#faf0e6'}" fill-opacity=".45"/>`; }
  if (bars.length) for (const [t, text] of gnTicksOf(min, max)) out += line(x(t), top, x(t), h) + `<text x="${x(t)}" y="${top - 6}" text-anchor="middle">${text}</text>`;
  g.points.forEach((p, n) => {
    const y = top + n * row, mine = bars.filter((b) => b.point === n), lanes = [...new Set(mine.map((b) => b.series))].sort((a, b) => a - b), size = Math.min(16, (row - 6) / (lanes.length || 1));
    out += line(0, y, left + width, y) + `<text x="${6 + p.level * 14}" y="${y + row / 2 + 4}"><title>${esc(p.text)}</title>${esc(cut(p.text, 34))}</text>`;
    for (const b of mine) {
      const at = y + (row - size * lanes.length) / 2 + lanes.indexOf(b.series) * size, [f, t] = [x(gnTime(b.from)), x(gnTime(b.to))];
      out += `<rect x="${f}" y="${at}" width="${Math.max(2, t - f)}" height="${size - 1}" rx="2" fill="${color(b)}"><title>${esc(`${p.text}, ${g.series[b.series].text}: ${gnDay(b.from)} – ${gnDay(b.to)}${b.text ? '. ' + b.text : ''}`)}</title></rect>`;
    }
  });
  out += line(0, h, left + width, h) + line(left, top, left, h);
  if (g.series.length > 1) g.series.forEach((s, i) => { const sx = left + (i % 4) * 150, sy = h + 10 + Math.floor(i / 4) * 20; out += `<rect x="${sx}" y="${sy}" width="10" height="10" rx="2" fill="${css(s.color) || '#5792ef'}"/><text x="${sx + 15}" y="${sy + 9}">${esc(cut(s.text, 20))}</text>`; });
  return out + '</svg>' + (bars.length < g.bars.length ? `<p class="note">Интервалов без дат: ${g.bars.length - bars.length}.</p>` : '');
}
