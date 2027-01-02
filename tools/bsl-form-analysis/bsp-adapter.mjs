// Adapter for the Standard Subsystems Library (БСП/SSL) API. BSP is a library
// shared by most configurations, not a configuration itself; its runtime
// caches (command tables built from all metadata) cannot be computed
// statically, so the documented extension points are run directly:
//   ОбщегоНазначения.ОбщийМодуль(Имя), ОбщегоНазначения.ПодсистемаСуществует(Имя)
//   ПодключаемыеКоманды.ПриСозданииНаСервере(Форма[, ПараметрыРазмещения]):
//     the form owner's manager procedures ДобавитьКомандыПечати,
//     ДобавитьКомандыСозданияНаОсновании and ДобавитьКомандыОтчетов (with the
//     extension interceptors of those procedures) fill command tables; the
//     commands go to the submenus BSP places them in.
//   УправлениеСвойствами.ПриСозданииНаСервере(Форма, Параметры): the placement
//     group (ИмяЭлементаДляРазмещения) and one field per additional attribute
//     of the data set's `properties`.
//   УправлениеКонтактнойИнформацией.ПриСозданииНаСервере(Форма, Объект, Параметры):
//     one field per contact information kind: the predefined kinds of the
//     owner's group of Справочник.ВидыКонтактнойИнформации (Справочник.X ->
//     СправочникX), or the data set's `contactKinds`.
//   ЗапретРедактированияРеквизитовОбъектов.ЗаблокироватьРеквизиты(Форма, ...):
//     the attributes of the manager's ПолучитьБлокируемыеРеквизитыОбъекта are
//     read only in a written object (Объект.Ссылка filled), plus the command
//     РазрешитьРедактированиеРеквизитовОбъекта.
//   ДатыЗапретаИзменения.ОбъектПриЧтенииНаСервере(Форма, Объект): the form is
//     read only when the data set's `changeProhibited` is true.
// An intrinsic returns undefined when its preconditions do not hold, and the
// call is then interpreted as ordinary code.

import { mdByFullName } from './metadata.mjs';
import { binData } from './bsl-binary.mjs';
import { dbOn, dbReference } from './bsl-db-objects.mjs';

export function isBspFormModule(name) {
  return /^(?:подключаемыекоманды|управлениесвойствами|управлениеконтактнойинформацией|запретредактированияреквизитовобъектов|датызапретаизменения)(?:клиентсервер|клиент|сервер|повтисп|переопределяемый)?$/i.test(name);
}

const COLLECTION = { документ: 'Документы', справочник: 'Справочники', обработка: 'Обработки', отчет: 'Отчеты',
  регистрсведений: 'РегистрыСведений', регистрнакопления: 'РегистрыНакопления', бизнеспроцесс: 'БизнесПроцессы',
  задача: 'Задачи', планвидовхарактеристик: 'ПланыВидовХарактеристик', журналдокументов: 'ЖурналыДокументов',
  плансчетов: 'ПланыСчетов', планвидоврасчета: 'ПланыВидовРасчета', планобмена: 'ПланыОбмена' };

// The table ОбщегоНазначения.ПрочитатьXMLВТаблицу reads: { name, columns, rows }, null when the text is not one.
function itemsXmlTable(text) {
  const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const attrs = (s) => {
    const out = {};
    for (const m of s.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]] = unesc(m[2] != null ? m[2] : m[3]);
    return out;
  };
  const head = /<Items\b([^>]*)>/.exec(String(text));
  if (!head) return null;
  const top = attrs(head[1]);
  const columns = String(top.Columns || '').split(',').map((c) => c.trim()).filter(Boolean);
  if (!columns.length) return null;
  const rows = [...String(text).slice(head.index).matchAll(/<Item\b([^>]*?)\/?>/g)].map((m) => attrs(m[1]));
  return { name: top.Description || '', columns, rows };
}

// Bars or squares by the characters of a code: it looks like one, a scanner does not read it.
function barcodeStandIn(w, h, square, code) {
  let seed = 7, d = '';
  const next = () => { seed = (seed * 31 + 11 + (code.charCodeAt(seed % (code.length || 1)) || 0)) % 65521; return seed; };
  const n = 25, rect = (x, y, a, b) => { d += `M${x} ${y}h${a}v${b}h-${a}z`; };
  if (square) {
    const eye = (x, y) => { rect(x, y, 7, 1); rect(x, y + 6, 7, 1); rect(x, y + 1, 1, 5); rect(x + 6, y + 1, 1, 5); rect(x + 2, y + 2, 3, 3); };
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!((x < 8 && (y < 8 || y > n - 9)) || (x > n - 9 && y < 8)) && next() % 2) rect(x, y, 1, 1);
    eye(0, 0); eye(n - 7, 0); eye(0, n - 7);
  } else for (let x = 0; x < 100; x += 1 + (next() % 3)) { const a = Math.min(1 + (next() % 3), 100 - x); rect(x, 0, a, 10); x += a; }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${square ? `${n} ${n}` : '100 10'}" preserveAspectRatio="${square ? 'xMidYMid' : 'none'}"><path d="${d}" fill="#000"/></svg>`;
}

export function bspIntrinsic(an, moduleName, lname, args, node) {
  const m = moduleName.toLowerCase();
  if (m === 'общегоназначения' || m === 'общегоназначенияклиент' || m === 'общегоназначенияклиентсервер') {
    if (lname === 'общиймодуль') {
      const v = args[0] && args[0].value;
      if (v && v.k === 'str' && an.index.isCommonModule(v.v.toLowerCase())) return { k: 'module', name: v.v };
      // "Отчеты.ДвиженияДокумента": the manager of an object with a manager module.
      const parts = v && v.k === 'str' ? v.v.split('.') : [];
      if (parts.length === 2 && an.index.managerModule(parts[0], parts[1])) return { k: 'manager', coll: parts[0], name: parts[1] };
      return undefined;
    }
    if (lname === 'естьреквизитилисвойствообъекта') {
      // Whether an object has a property: answered for the form, its items and structures.
      const obj = args[0] && args[0].value && an.force(args[0].value);
      const name = args[1] && args[1].value && an.force(args[1].value);
      if (!obj || !name || name.k !== 'str') return undefined;
      const l = name.v.toLowerCase();
      if (obj.k === 'form') return { k: 'bool', v: an.model.attributes.has(l) || ['элементы', 'items', 'команды', 'commands', 'параметры', 'parameters', 'объект', 'условноеоформление'].includes(l) };
      if (obj.k === 'items') return { k: 'bool', v: an.model.items.has(l) && !an.model.items.get(l).missing };
      if (obj.k === 'struct') return { k: 'bool', v: obj.map.has(l) };
      return undefined;
    }
    if (lname === 'прочитатьxmlвтаблицу') {
      // <Items Description Columns><Item Колонка="..."/></Items> (a template's
      // text): the structure { ИмяТаблицы, Данные } with a value table of strings.
      const v = args[0] && args[0].value && an.force(args[0].value);
      const table = v && v.k === 'str' ? itemsXmlTable(v.v) : null;
      if (!table) return undefined;
      const columns = new Map(table.columns.map((c) => [c.toLowerCase(), 'Строка']));
      const items = table.rows.map((r) => ({ k: 'struct', columns,
        map: new Map(table.columns.map((c) => [c.toLowerCase(), { name: c, value: { k: 'str', v: r[c] == null ? '' : r[c] } }])) }));
      const data = { k: 'array', items, conds: items.map(() => null), tabular: true, valueTable: true, columns };
      return { k: 'struct', map: new Map([['имятаблицы', { name: 'ИмяТаблицы', value: { k: 'str', v: table.name } }], ['данные', { name: 'Данные', value: data }]]) };
    }
    if (lname === 'контрольнаясуммастрокой') {
      // A checksum of a value the analysis knows in full: not the MD5 of its XML,
      // but the same text for the same value — what map keys of BSP need.
      const v = args[0] && args[0].value && an.force(args[0].value);
      // A string: its MD5 as BSP gives it (upper-case hex, checked live on command names).
      if (v && v.k === 'str') return { k: 'str', v: md5(v.v).toUpperCase() };
      const t = v ? stableText(an, v) : null;
      return t == null ? undefined : { k: 'str', v: md5(t).toUpperCase() };
    }
    if (lname === 'скопироватьрекурсивно') {
      // A deep copy of a value the analysis holds: no need to walk it in BSL.
      const v = args[0] && args[0].value && an.force(args[0].value);
      return v ? an.copyValue(v) : undefined;
    }
    if (lname === 'значениессылочноготипа') {
      // A reference of the data set is one; primitive values, structures and the
      // form's object data are not.
      const v = args[0] && args[0].value && an.force(args[0].value);
      if (!v) return undefined;
      if (v.k === 'mdenum') return { k: 'bool', v: true };
      if (v.db || ['str', 'num', 'bool', 'date', 'undef', 'null', 'struct', 'array'].includes(v.k) || (v.k === 'data' && an.isMainData(v))) return { k: 'bool', v: false };
      return undefined;
    }
    if (lname === 'значениереквизитаобъекта' || lname === 'значенияреквизитовобъекта') {
      // An object's attributes from the data set (objects); an empty reference
      // gives Неопределено. Otherwise the library code runs (a query: unknown).
      const ref = args[0] && args[0].value && an.force(args[0].value);
      const names = args[1] && args[1].value && an.force(args[1].value);
      if (!ref || !names) return undefined;
      const list = names.k === 'str' ? names.v.split(',').map((s) => s.trim()).filter(Boolean)
        : names.k === 'array' ? names.items.map((x) => (x.k === 'str' ? x.v : null))
        : names.k === 'struct' ? [...names.map.values()].map((f) => f.name) : null;
      // A structure names the attribute in its value: { Псевдоним: "Партнер.Наименование" }.
      if (names.k === 'struct' && [...names.map.values()].some((f) => { const v = an.force(f.value); return v.k !== 'undef' && !(v.k === 'str' && (!v.v || v.v.toLowerCase() === f.name.toLowerCase())); })) return undefined;
      if (!list || list.some((x) => x == null)) return undefined;
      const one = lname === 'значениереквизитаобъекта';
      // The library refuses what is no reference.
      if (ref.k === 'undef' && an.strict) return undefined;
      if (ref.k === 'undef') {
        if (one) return { k: 'undef' };
        const map = new Map(list.map((n) => [n.toLowerCase(), { name: n, value: { k: 'undef' } }]));
        return { k: 'struct', map };
      }
      if (ref.k !== 'mdenum') return undefined;
      // The library reads by a query: an empty reference has no row, Неопределено of every attribute.
      if (dbOn(an) && /\.(ПустаяСсылка|EmptyRef)$/i.test(ref.text) && list.every((n) => /^[\p{L}_][\p{L}\d_]*$/u.test(n))) {
        return one ? { k: 'undef' } : { k: 'struct', map: new Map(list.map((n) => [n.toLowerCase(), { name: n, value: { k: 'undef' } }])) };
      }
      const values = list.map((n) => an.objectAttribute(ref.text, n) || (dbOn(an) && /^[\p{L}_][\p{L}\d_]*$/u.test(n) && dbReference(an, ref, n.toLowerCase())) || null);
      // A tabular section comes of the query as its result: the code of the library runs.
      if (values.some((v) => !v || v.part)) return undefined;
      if (one) return values[0];
      return { k: 'struct', map: new Map(list.map((n, i) => [n.toLowerCase(), { name: n, value: values[i] }])) };
    }
    if (lname === 'подсистемасуществует') {
      const v = args[0] && args[0].value;
      if (!v || v.k !== 'str') return undefined;
      return { k: 'bool', v: subsystemExists(an.index.source, v.v) };
    }
  }
  // The current user is data of the data set (ТекущийПользователь), its
  // attributes come from the set's objects.
  // Without it in the set: the session parameter the base gives ("Из базы" reads
  // it), else a user of the infobase — not an external one, as full rights assume.
  if ((m === 'пользователи' || m === 'пользователиклиентсервер' || m === 'пользователиклиент') && (lname === 'текущийпользователь' || lname === 'авторизованныйпользователь')) {
    if (an.mocks.data.has('текущийпользователь')) return an.dataValue('ТекущийПользователь');
    const session = an.dataValue('ПараметрыСеанса.ТекущийПользователь');
    if (session && (session.k === 'mdenum' || session.k === 'undef')) return session;
    return { k: 'mdenum', text: 'Справочники.Пользователи.<текущий пользователь>' };
  }
  // Over the tables of a base the user is the current one with the roles of the data set.
  if (m === 'пользователи' && lname === 'этополноправныйпользователь' && dbOn(an)) {
    const user = args[0] && args[0].value ? an.force(args[0].value) : null, system = args[1] && args[1].value ? an.force(args[1].value) : null;
    const own = user && user.k === 'mdenum' ? bspIntrinsic(an, 'Пользователи', 'авторизованныйпользователь', [], node) : null;
    if ((user && user.k !== 'undef' && !(own && own.k === 'mdenum' && own.text === user.text)) || (system && system.k !== 'bool')) return undefined;
    const has = (role) => { const given = an.mocks.roles.get(role); return typeof given === 'boolean' ? given : an.mocks.fullRights; };
    return { k: 'bool', v: has('полныеправа') && (!system || !system.v || has('администраторсистемы')) };
  }
  if (m === 'пользователи' && lname === 'этосеансвнешнегопользователя') {
    const user = bspIntrinsic(an, 'Пользователи', 'авторизованныйпользователь', [], node);
    return user.k === 'mdenum' ? { k: 'bool', v: /^Справочники\.ВнешниеПользователи\./i.test(user.text) } : undefined;
  }
  // The checksum goes over the internal string of types, which has the identifiers of the base: here a text of its own,
  // the same for the same value.
  if (m === 'управлениедоступомслужебный' && lname === 'хешсуммаданных' && dbOn(an)) {
    const v = args[0] && args[0].value && an.force(args[0].value), t = v ? stableText(an, v) : null;
    return { k: 'str', v: md5(t == null ? 'данные' : t) };
  }
  const form0 = args[0] && args[0].value && an.force(args[0].value);
  if (form0 && form0.k === 'form') {
    if (m === 'управлениесвойствами' && lname === 'присозданиинасервере') return properties(an, args[1] && args[1].value, node);
    if (m === 'управлениеконтактнойинформацией' && lname === 'присозданиинасервере') return contactInformation(an, args[2] && args[2].value, node);
    if (m === 'запретредактированияреквизитовобъектов' && lname === 'заблокироватьреквизиты') return lockAttributes(an, args[1] && args[1].value, args[2] && args[2].value, node);
    if (m === 'датызапретаизменения' && lname === 'объектпричтениинасервере') return closingDates(an, node);
  }
  // A background job runs elsewhere: its result is not known when the form opens.
  if (m === 'длительныеоперации' && (lname === 'выполнитьвфоне' || lname === 'выполнитьфункцию' || lname === 'выполнитьпроцедуру')) {
    an.note('assumption', 'фоновое задание не выполняется: ДлительныеОперации.' + lname);
    return { k: 'unknown', text: 'ДлительныеОперации.' + lname + '(...)' };
  }
  // Barcodes are drawn by an add-in the server loads: a picture of the asked size stands in for its own.
  if (m === 'генерацияштрихкода' && lname === 'изображениештрихкода' && dbOn(an)) {
    const given = args[0] && args[0].value && an.force(args[0].value), part = (n) => { const f = given && given.k === 'struct' && given.map.get(n); return f ? an.force(f.value) : null; };
    const size = (n) => { const v = part(n); return v && v.k === 'num' && v.v >= 1 ? Math.min(4000, Math.round(v.v)) : 1; }, type = part('типкода'), code = part('штрихкод');
    if (!given || given.k !== 'struct') return undefined;
    an.action('assumed', 'Штрихкод рисует внешняя компонента: в документе условная картинка того же размера', node);
    const data = binData(new TextEncoder().encode(barcodeStandIn(size('ширина'), size('высота'), !!type && type.k === 'num' && [16, 17].includes(type.v), code && code.k !== 'unknown' ? String(code.v ?? '') : '')));
    const picture = an.newRec('Картинка');
    picture.exactType = true;
    picture.bytes = data.bytes;
    const map = new Map([['Результат', { k: 'bool', v: true }], ['ДвоичныеДанные', data], ['Картинка', picture]].map(([name, value]) => [name.toLowerCase(), { name, value }]));
    return { k: 'struct', map };
  }
  // Over the data of a base the code of the library itself runs: the stand-ins are for a preview without data.
  if (dbOn(an)) return undefined;
  if (m === 'подключаемыекоманды' && lname === 'присозданиинасервере') {
    const form = args[0] && args[0].value;
    if (!form || form.k !== 'form') return undefined;
    attachableCommands(an, args[1] && args[1].value, node);
    return { k: 'undef' };
  }
  if (m === 'подключаемыекомандыклиентсервер' && lname === 'обновитькоманды') {
    const form = args[0] && args[0].value && an.force(args[0].value);
    if (!form || form.k !== 'form') return undefined;
    updateCommands(an, node);
    return { k: 'undef' };
  }
  return undefined;
}

// ПодключаемыеКомандыКлиентСервер.ОбновитьКоманды(Форма, Объект): a placed command
// with visibility conditions is shown when they hold for the object's data now.
function updateCommands(an, node) {
  for (const x of an.commandConditions || []) {
    const holds = visibilityHolds(an, x.conditions, x.path);
    if (holds === null) setProp(an, node, ATTACHED, x.name, 'Видимость', false, [...x.cond, 'условия видимости команды «' + x.title + '»']);
    else setProp(an, node, ATTACHED, x.name, 'Видимость', holds, x.cond);
  }
}

// The text of a value known in full (primitive values, references, types and
// structures, arrays of them), null otherwise.
export function stableText(an, v, depth = 0) {
  v = an.force(v);
  if (!v || depth > 6) return null;
  switch (v.k) {
    case 'str': return 's' + JSON.stringify(v.v);
    case 'num': case 'bool': return v.k + String(v.v);
    case 'date': return 'd' + v.v;
    case 'undef': return 'u';
    case 'null': return 'n';
    case 'enum': case 'mdenum': return v.mock ? null : 'r' + v.text.toLowerCase();
    case 'type': return 't' + v.name.toLowerCase();
    case 'typedesc': return 'T' + v.types.join('|').toLowerCase();
    case 'array': {
      if (v.conds.some(Boolean)) return null;
      const parts = v.items.map((x) => stableText(an, x, depth + 1));
      return parts.includes(null) ? null : '[' + parts.join(',') + ']';
    }
    case 'struct': {
      const parts = [];
      for (const [k, f] of v.map) { if (f.cond && !depth) return null; const x = stableText(an, f.value, depth + 1); if (x == null) return null; parts.push(k + ':' + x); }
      return '{' + parts.join(',') + '}';
    }
    // Inside a value (a field of command parameters) an unknown part is named
    // by where it comes from: the same code gives the same text. Not at the top:
    // a value unknown as a whole has no checksum.
    case 'unknown': case 'lazy': return depth ? 'U' + v.text : null;
    case 'rec': return depth ? 'R' + v.type + (v.text || '') : null;
    default: return null;
  }
}

function subsystemExists(source, fullName) {
  const parts = fullName.split('.');
  const rel = parts.map((p, i) => (i === 0 ? 'Subsystems/' + p : 'Subsystems/' + p)).join('/') + '.xml';
  return ['', ...source.extensions].some((owner) => source.read(owner, rel) != null);
}

let current = null; // the analyzer, to compute lazy field values

// A row of a value table is a structure (Новый ТаблицаЗначений), an adapter's own one a record.
// ПодключаемыеКомандыКлиентСервер.УсловияВыполняются over the object's data: true,
// false, or null when a condition or a value is not known. An attribute the
// object does not have is skipped, as there.
const STANDARD_ATTRS = new Set(['ссылка', 'пометкаудаления', 'проведен', 'номер', 'дата', 'код', 'наименование', 'родитель', 'владелец', 'этогруппа']);
function visibilityHolds(an, conditions, path = an.cond) {
  const meta = an.ownerMeta();
  if (!meta) return null;
  let unsure = false;
  for (let i = 0; i < conditions.items.length; i++) {
    const conds = conditions.conds && conditions.conds[i];
    const u = an.force(conditions.items[i]);
    const attr = u && u.k === 'struct' ? prop(u, 'реквизит') : null;
    if (typeof attr !== 'string' || (conds && conds.some((x) => !path.includes(x)))) { unsure = true; continue; }
    const l = attr.toLowerCase();
    // СкрыватьКомандуРазблокировкиОбъекта: the unlock command is hidden while the
    // form has no command ОбновлениеВерсииИБ_ОбъектЗаблокирован (the object is not locked).
    if (l === 'обновлениеверсиииб_объектзаблокирован') {
      if (!an.createdCommands.has(l) && !an.model.commands.has(l)) return false;
      unsure = true;
      continue;
    }
    if (!STANDARD_ATTRS.has(l) && !meta.attributes.some((a) => a.name.toLowerCase() === l)) continue;
    const value = an.force(an.dataValue('Объект.' + attr));
    const kindValue = an.force(field(u, 'видсравнения'));
    const kind = kindValue && /\.([^.]+)$/.exec(kindValue.text || '');
    const expected = an.force(field(u, 'значение'));
    let ok = null;
    switch (kind && kind[1].toLowerCase()) {
      case 'равно': ok = an.valuesEqual(value, expected); break;
      case 'неравно': { const e = an.valuesEqual(value, expected); ok = e == null ? null : !e; break; }
      case 'заполнено': case 'незаполнено': {
        const empty = value.k === 'undef' || value.k === 'null' || (value.k === 'str' && !value.v.trim()) || (value.k === 'num' && !value.v)
          || ((value.k === 'mdenum') && /\.(ПустаяСсылка|EmptyRef)$/i.test(value.text));
        const filled = empty ? false : ['str', 'num', 'bool', 'mdenum', 'enum', 'date'].includes(value.k) ? true : null;
        ok = filled == null ? null : kind[1].toLowerCase() === 'заполнено' ? filled : !filled;
        break;
      }
      case 'всписке': case 'невсписке': {
        if (!expected || expected.k !== 'array') break;
        const hits = expected.items.map((x) => an.valuesEqual(value, x));
        const found = hits.includes(true) ? true : hits.every((h) => h === false) ? false : null;
        ok = found == null ? null : kind[1].toLowerCase() === 'всписке' ? found : !found;
        break;
      }
      default: break;
    }
    if (ok === false) return false;
    if (ok == null) unsure = true;
  }
  return unsure ? null : true;
}

function field(row, name) {
  if (row && row.k === 'struct') { const f = row.map.get(name); return f ? f.value : undefined; }
  return row && row.props ? row.props.get(name) : undefined;
}
function setField(row, name, value) {
  if (row.k === 'struct') row.map.set(name, { name, value }); else row.props.set(name, value);
}
function rowsOf(table) {
  if (!table) return [];
  if (table.k === 'array') return table.items.map((row, i) => ({ row, cond: table.conds[i] || [] }));
  if (table.k === 'rec') return table.items.map((row, i) => ({ row, cond: table.itemConds[i] || [] }));
  return [];
}
const valueTable = () => ({ k: 'array', items: [], conds: [], tabular: true, valueTable: true, columns: new Map() });

function prop(row, name) {
  const v = current ? current.force(field(row, name)) : field(row, name);
  return v && v.k === 'str' ? v.v : v && v.k !== 'rec' ? v : null;
}

const text = (x) => (typeof x === 'string' ? x : '');
const numProp = (rec, name) => { const v = prop(rec, name); return v && v.k === 'num' ? v.v : 0; };
const boolProp = (rec, name) => { const v = prop(rec, name); return v && v.k === 'bool' ? v.v : null; };
// A platform value written as Коллекция.Значение (ОтображениеКнопки.Картинка, БиблиотекаКартинок.Печать).
const enumProp = (rec, name) => { const v = prop(rec, name); return v && (v.k === 'enum' || v.k === 'mdenum') && ENUM_TEXT.test(v.text) ? v.text : null; };

// Code of the library run for a value only: its effects are dropped, and it
// gets its own share of the step budget.
function isolated(an, what, run) {
  const saved = { effects: an.effects.length, cond: an.cond.length };
  try {
    return an.bounded(an.options.callSteps, run, what, () => null);
  } finally {
    an.effects.length = saved.effects;
    an.cond.length = saved.cond;
  }
}

// ---------- attachable commands (ПодключаемыеКоманды) ----------
// ПодключаемыеКоманды.ПриСозданииНаСервере builds a command table for the form
// (КэшФормы) and outputs it (ВывестиКоманды): one submenu per command kind with
// the groups <Подменю>Важное, <Подменю>Обычное and <Подменю>СмТакже.

// Without ПодключаемыеКомандыПовтИсп.ВидыКоманд (an older library): the kinds
// the owner's manager fills.
const FALLBACK_KINDS = [
  { name: 'СозданиеНаОсновании', submenu: 'ПодменюСоздатьНаОсновании', title: 'Создать на основании', order: 0 },
  { name: 'Печать', submenu: 'ПодменюПечать', title: 'Печать', order: 0 },
  { name: 'Отчеты', submenu: 'ПодменюОтчеты', title: 'Отчеты', order: 0 },
  { name: 'КоманднаяПанель', submenu: '', title: 'КоманднаяПанель', order: 90 },
];

// The kinds as ПодключаемыеКомандыПовтИсп.ВидыКоманд lists them: the handlers
// ПриОпределенииВидовПодключаемыхКоманд of the subsystems and of the
// configuration fill a table, run here; then the defaults of that function.
function commandKinds(an) {
  if (an.bspCommandKinds) return an.bspCommandKinds;
  const module = an.index.commonModule('ПодключаемыеКомандыПовтИсп');
  const entry = module && module.get('видыкоманд');
  const table = entry && isolated(an, 'ПодключаемыеКомандыПовтИсп.ВидыКоманд', () => an.force(an.invokeEntry(module, entry, [], false, null)));
  if (!rowsOf(table).length) return (an.bspCommandKinds = FALLBACK_KINDS);
  const kinds = [];
  const seen = new Set();
  for (const { row } of rowsOf(table)) {
    const name = text(prop(row, 'имя'));
    // A kind is added once: later handlers check ВидыПодключаемыхКоманд.Найти(Имя).
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const submenu = prop(row, 'имяподменю');
    kinds.push({
      name,
      submenu: typeof submenu === 'string' && (submenu || name === 'КоманднаяПанель') ? submenu : 'Подменю' + name,
      title: text(prop(row, 'заголовок')) || name,
      order: numProp(row, 'порядок'),
      picture: enumProp(row, 'картинка'),
      display: enumProp(row, 'отображение'),
      groupKind: enumProp(row, 'видгруппыформы'),
    });
  }
  if (!seen.has('команднаяпанель')) kinds.push({ name: 'КоманднаяПанель', submenu: '', title: 'КоманднаяПанель', order: 90 });
  kinds.sort((a, b) => a.order - b.order);
  return (an.bspCommandKinds = kinds);
}

// The owner's manager procedures the library calls for the owner as a source
// of commands: УправлениеПечатью (print commands of the form), СозданиеНаОсновании
// and ВариантыОтчетов. Their subsystem handlers read caches of all the
// metadata, so the manager procedures are run instead, with the defaults the
// handlers give.
const MANAGER_COMMANDS = [
  { proc: 'добавитькомандыпечати', kind: 'Печать', withParams: false },
  { proc: 'добавитькомандысозданиянаосновании', kind: 'СозданиеНаОсновании', withParams: true },
  { proc: 'добавитькомандыотчетов', kind: 'Отчеты', withParams: true },
];
// The other handlers ПодключаемыеКомандыПовтИсп.КэшФормы calls for the command
// table (ИнтеграцияПодсистемБСП dispatches to the subsystems).
const COMMAND_HANDLERS = ['ЗаполнениеОбъектов', 'ИнтеграцияПодсистемБСП', 'ПодключаемыеКомандыПереопределяемый'];
const MANAGER_KINDS = new Set(MANAGER_COMMANDS.map((x) => x.kind.toLowerCase()));

const OWNER_REF_TYPE = { документ: 'ДокументСсылка', справочник: 'СправочникСсылка', бизнеспроцесс: 'БизнесПроцессСсылка', задача: 'ЗадачаСсылка',
  планвидовхарактеристик: 'ПланВидовХарактеристикСсылка', плансчетов: 'ПланСчетовСсылка', планвидоврасчета: 'ПланВидовРасчетаСсылка', планобмена: 'ПланОбменаСсылка' };
const OWNER_XML_REF = { документ: 'DocumentRef', справочник: 'CatalogRef', бизнеспроцесс: 'BusinessProcessRef', задача: 'TaskRef',
  планвидовхарактеристик: 'ChartOfCharacteristicTypesRef', плансчетов: 'ChartOfAccountsRef', планвидоврасчета: 'ChartOfCalculationTypesRef', планобмена: 'ExchangePlanRef' };

const strValue = (v) => ({ k: 'str', v });
const struct = (o) => ({ k: 'struct', map: new Map(Object.entries(o).map(([k, v]) => [k.toLowerCase(), { name: k, value: v }])) });

function attachableCommands(an, placement, node) {
  current = an;
  const parts = an.formName.split('.');
  if (parts.length !== 4) { an.note('bsp', 'подключаемые команды: источник формы ' + an.formName + ' не определён'); return; }
  const kindLower = parts[0].toLowerCase();
  const collection = COLLECTION[kindLower];
  const manager = collection && an.index.managerModule(collection, parts[1]);
  if (!manager) return;
  const isObjectForm = !/списк|выбор/i.test(parts[3]);
  const field = (name) => placement && placement.k === 'struct' && placement.map.get(name) ? an.force(placement.map.get(name).value) : null;
  const prefixValue = field('префиксгрупп');
  const prefix = prefixValue && prefixValue.k === 'str' ? prefixValue.v : '';
  const owner = { full: parts[0] + '.' + parts[1], type: OWNER_REF_TYPE[kindLower] ? OWNER_REF_TYPE[kindLower] + '.' + parts[1] : null, xmlType: OWNER_XML_REF[kindLower] ? 'cfg:' + OWNER_XML_REF[kindLower] + '.' + parts[1] : null };
  const kinds = commandKinds(an);
  // A command the subsystems' handlers output themselves (ВариантыОтчетов calls the
  // managers' ДобавитьКомандыОтчетов) is not taken from the manager again: same kind and title.
  const fromHandlers = handlerCommands(an, parts, owner, isObjectForm);
  const seen = new Set(fromHandlers.map((c) => (text(prop(c.row, 'вид')) + '|' + text(prop(c.row, 'представление'))).toLowerCase()));
  const fromManager = managerCommands(an, manager, parts, owner, isObjectForm, node)
    .filter((c) => !seen.has((text(prop(c.row, 'вид')) + '|' + text(prop(c.row, 'представление'))).toLowerCase()));
  const commands = [...fromHandlers, ...fromManager]
    .filter((c) => keepCommand(an, c, parts, owner, isObjectForm));
  for (const c of commands) {
    c.kind = text(prop(c.row, 'вид'));
    const imp = text(prop(c.row, 'важность'));
    c.importance = imp === 'Важное' ? 1 : imp === 'СмТакже' ? 3 : 2;
    c.order = numProp(c.row, 'порядок');
    c.title = text(prop(c.row, 'представление'));
    c.id = commandId(an, c.row);
  }
  const barValue = field('команднаяпанель');
  const bar = barValue && barValue.k === 'item' ? barValue.node : commandBarOf(an, prefix, isObjectForm);
  outputCommands(an, node, kinds, commands, prefix, bar);
}

// Rows of the subsystems' handlers. A row added in a loop over what the
// analysis cannot list (print command settings, attached data processors,
// query results) is not a command of this form: such loops are dropped.
function handlerCommands(an, parts, owner, isObjectForm) {
  const row = an.newRec('СтрокаДереваЗначений');
  row.props.set('метаданные', mdByFullName(owner.full) || { k: 'unknown', text: owner.full });
  row.props.set('полноеимя', strValue(owner.full));
  row.props.set('менеджер', { k: 'manager', coll: COLLECTION[parts[0].toLowerCase()], name: parts[1] });
  row.props.set('вид', strValue(parts[0].toUpperCase()));
  if (owner.type) row.props.set('типссылкиданных', { k: 'type', name: owner.type });
  row.props.set('этожурналдокументов', { k: 'bool', v: parts[0].toLowerCase() === 'журналдокументов' });
  row.props.set('строки', { k: 'array', items: [], conds: [] });
  const sources = an.newRec('ДеревоЗначений');
  sources.props.set('строки', { k: 'array', items: [row], conds: [null] });
  const settings = struct({
    ВидВРег: strValue(parts[0].toUpperCase()), ИмяФормы: strValue(an.formName), МетаданныеФормы: mdByFullName(an.formName) || { k: 'undef' },
    ТипыИсточников: { k: 'array', items: owner.type ? [{ k: 'type', name: owner.type }] : [], conds: owner.type ? [null] : [] },
    ЭтоФормаОбъекта: { k: 'bool', v: isObjectForm }, ФункциональныеОпции: struct({}),
  });
  const attached = valueTable();
  const table = commandTable(an);
  const base = [...an.cond];
  // КэшФормы: СозданиеНаОсновании first, when the owner's type is connected to it
  // (СозданиеНаОсновании.ОбъектыПодключеныКПодсистеме), then the other handlers.
  const createBased = an.index.commonModule('СозданиеНаОсновании');
  const connected = createBased && createBased.get('объектыподключеныкподсистеме');
  const handlers = [...COMMAND_HANDLERS];
  if (connected && createBased.get('приопределениикомандподключенныхкобъекту')) {
    const types = settings.map.get('типыисточников').value;
    const v = isolated(an, 'СозданиеНаОсновании.ОбъектыПодключеныКПодсистеме', () => an.force(an.invokeEntry(createBased, connected, [{ value: types, ref: null }], false, null)));
    if (v && v.k === 'bool' && v.v) handlers.unshift('СозданиеНаОсновании');
  }
  for (const name of handlers) {
    const module = an.index.commonModule(name);
    const entry = module && module.get('приопределениикомандподключенныхкобъекту');
    if (!entry || !(entry.base || entry.ext || entry.change || entry.instead.length)) continue;
    isolated(an, name + '.ПриОпределенииКомандПодключенныхКОбъекту',
      () => an.invokeEntry(module, entry, [settings, sources, attached, table].map((value) => ({ value, ref: null })), false, null));
  }
  const result = [];
  rowsOf(table).forEach(({ row: r, cond: rowCond }) => {
    const cond = rowCond.filter((c) => !base.includes(c));
    if (cond.some((c) => /^для каждого /i.test(c))) return;
    const kind = text(prop(r, 'вид'));
    if (!kind || MANAGER_KINDS.has(kind.toLowerCase()) && !prop(r, 'представление')) return;
    result.push({ row: r, cond });
  });
  return result;
}

// The command table of ПодключаемыеКоманды.ТаблицаКоманд: its collection
// columns (УсловияВидимости) hold a new collection in every row.
function commandTable(an, moduleName = 'ПодключаемыеКоманды', fn = 'ТаблицаКоманд') {
  const module = an.index.commonModule(moduleName);
  const entry = module && module.get(fn.toLowerCase());
  const t = entry && isolated(an, moduleName + '.' + fn, () => an.force(an.invokeEntry(module, entry, [], false, null)));
  return t && t.k === 'array' && t.valueTable ? t : valueTable();
}

function managerCommands(an, manager, parts, owner, isObjectForm, node) {
  const result = [];
  for (const source of MANAGER_COMMANDS) {
    const entry = manager.get(source.proc);
    if (!entry || !(entry.base || entry.ext || entry.after.length)) continue;
    // The tables the subsystems give the manager procedures: the print commands'
    // collection, or the columns of the command table (СкопироватьКолонки).
    const table = source.kind === 'Печать' ? commandTable(an, 'УправлениеПечатью', 'СоздатьКоллекциюКомандПечати') : commandTable(an);
    const params = struct({ ИмяФормы: strValue(an.formName), ЭтоФормаОбъекта: { k: 'bool', v: isObjectForm }, ВидВРег: strValue(parts[0].toUpperCase()) });
    const args = [{ value: table, ref: null }];
    if (source.withParams) args.push({ value: params, ref: null });
    an.invokeEntry(manager, entry, args, false, node);
    rowsOf(table).forEach(({ row, cond }) => {
      const set = (name, value) => setField(row, name, value);
      if (source.kind === 'Печать') {
        if (boolProp(row, 'отключена')) return;
        if (prop(row, 'месторазмещения')) set('подменю', field(row, 'месторазмещения'));
        if (prop(row, 'списокформ')) set('видимостьвформах', field(row, 'списокформ'));
        if (boolProp(row, 'основнаяпечатнаяформа')) set('важность', strValue('Важное'));
        // УправлениеПечатью.ПриОпределенииКомандПодключенныхКОбъекту copies the fields but the handler.
        set('обработчик', strValue('УправлениеПечатьюСлужебныйКлиент.ОбработчикКоманды'));
      } else {
        if (!text(prop(row, 'менеджер')) && source.kind === 'СозданиеНаОсновании') set('менеджер', strValue(owner.full));
        if (!text(prop(row, 'обработчик')) && !text(prop(row, 'имяформы'))) set('имяформы', strValue(source.kind === 'Отчеты' ? 'Форма' : 'ФормаОбъекта'));
        if (!numProp(row, 'порядок')) set('порядок', { k: 'num', v: 50 });
      }
      set('вид', strValue(source.kind));
      result.push({ row, cond });
    });
  }
  return result;
}

// The filters of КэшФормы: purpose, forms, functional options, parameter type.
function keepCommand(an, c, parts, owner, isObjectForm) {
  const row = c.row;
  const purpose = prop(row, 'назначение');
  if (purpose === 'ДляСписка' && isObjectForm) return false;
  if (purpose === 'ДляОбъекта' && !isObjectForm) return false;
  const forms = text(prop(row, 'видимостьвформах')).toUpperCase().split(',').map((s) => s.trim()).filter(Boolean);
  if (forms.length && !forms.includes(parts[3].toUpperCase()) && !forms.includes(an.formName.toUpperCase())) return false;
  const options = text(prop(row, 'функциональныеопции')).split(',').map((s) => s.trim()).filter(Boolean);
  if (options.length) {
    const values = options.map((o) => an.optionValue(o));
    if (values.every((v) => v === false)) return false;
    if (!values.some((v) => v === true)) c.cond = [...c.cond, 'ПолучитьФункциональнуюОпцию("' + options.join('" или "') + '")'];
  }
  if (owner.type && typeContains(an, field(row, 'типпараметра'), owner) === false) return false;
  return true;
}

// Whether a command's parameter type takes the owner: true, false or null (unknown).
function typeContains(an, value, owner) {
  const v = value && an.force(value);
  if (!v || v.k === 'undef') return null;
  if (v.k === 'type') return v.name.toLowerCase() === owner.type.toLowerCase();
  if (v.k === 'typedesc') {
    if (!v.types.length) return null;
    if (v.types.some((t) => t.toLowerCase() === owner.type.toLowerCase())) return true;
    return v.types.some((t) => /^⟨|\(|^Метаданные\./.test(t)) ? null : false;
  }
  const m = v.k === 'unknown' && /^Метаданные\.ОпределяемыеТипы\.([\p{L}\p{Nd}_]+)\.Тип$/u.exec(v.text || '');
  return m ? definedTypeContains(an.index.source, m[1], owner) : null;
}

// A defined type of the configuration or an extension holds the owner's reference type.
function definedTypeContains(source, name, owner) {
  if (!owner.xmlType) return null;
  let found = false;
  let known = false;
  for (const o of ['', ...source.extensions]) {
    const xml = source.read(o, 'DefinedTypes/' + name + '.xml');
    if (xml == null) continue;
    known = true;
    const types = [...xml.matchAll(/<v8:Type>\s*([^<\s]+)\s*<\/v8:Type>/g)].map((x) => x[1]);
    const sets = [...xml.matchAll(/<v8:TypeSet>\s*([^<\s]+)\s*<\/v8:TypeSet>/g)].map((x) => x[1]);
    if (types.includes(owner.xmlType) || sets.includes(owner.xmlType.replace(/\..*$/, '')) || sets.includes('cfg:AnyRef')) found = true;
  }
  return known ? found : null;
}

// Идентификатор, or "Авто_" + the MD5 of Менеджер/ИмяФормы/Обработчик (КэшФормы).
function commandId(an, row) {
  const id = text(prop(row, 'идентификатор'));
  if (id) return id;
  const keys = ['менеджер', 'имяформы', 'обработчик'].map((k) => prop(row, k));
  if (keys.some((x) => x != null && typeof x !== 'string')) return null;
  return 'Авто_' + md5(keys.map(text).join('/')).toUpperCase();
}

// КоманднаяПанельФормы: the group ПодключаемыеКоманды, КоманднаяПанель or
// ОсновнаяКоманднаяПанель (with the prefix), else the form's command bar.
function commandBarOf(an, prefix, isObjectForm) {
  for (const name of ['ПодключаемыеКоманды', 'КоманднаяПанель', 'ОсновнаяКоманднаяПанель']) {
    const n = itemNode(an, prefix + name);
    if (n) return n;
  }
  const table = prefix ? itemNode(an, prefix) : !isObjectForm ? itemNode(an, 'Список') : null;
  const tableBar = table && table.children.find((c) => c.tag === 'AutoCommandBar');
  return tableBar || commandBar(an) || an.model.root;
}

const IMPORTANCE = ['Важное', 'Обычное', 'СмТакже'];
const IMPORTANCE_TITLE = { Важное: 'Важное', Обычное: 'Обычное', СмТакже: 'См. также' };
const GROUP_KIND = { подменю: 'Popup', группакнопок: 'ButtonGroup', обычнаягруппа: 'UsualGroup' };
const ATTACHED = 'attachableCommands';
const VALID_ID = /^[\p{L}_][\p{L}\p{Nd}_]*$/u;

function buttonCount(n) {
  return n.children.reduce((s, c) => s + (c.type === 'КнопкаФормы' ? 1 : c.type === 'ГруппаФормы' ? buttonCount(c) : 0), 0);
}

// ВывестиКоманды: kinds in their order, commands by importance, order and
// presentation; a submenu per kind (the form's own, or a new one in the
// command bar) with its importance groups.
function outputCommands(an, node, kinds, commands, prefix, bar) {
  const kindIndex = new Map(kinds.map((k, i) => [k.name.toLowerCase(), i]));
  commands = commands.filter((c) => {
    if (kindIndex.has(c.kind.toLowerCase())) return true;
    an.note('bsp', 'подключаемая команда «' + c.title + '»: вид ' + c.kind + ' не объявлен');
    return false;
  });
  commands.sort((a, b) => kindIndex.get(a.kind.toLowerCase()) - kindIndex.get(b.kind.toLowerCase())
    || a.importance - b.importance || a.order - b.order || a.title.localeCompare(b.title, 'ru'));
  const submenus = [];
  const byName = new Map();
  const register = (name, template, fallback) => {
    const key = name.toLowerCase();
    if (byName.has(key)) return byName.get(key);
    const info = registerSubmenu(an, node, name, template, bar, fallback);
    if (info && info !== fallback) { submenus.push(info); byName.set(key, info); }
    return info;
  };
  for (const kind of kinds) {
    const own = commands.filter((c) => c.kind.toLowerCase() === kind.name.toLowerCase());
    if (!own.length && kind.name !== 'СозданиеНаОсновании') continue;
    const main = register(kind.submenu ? prefix + kind.submenu : '', kind, null);
    for (const c of own) {
      const sub = text(prop(c.row, 'подменю'));
      const info = sub ? register(prefix + sub, null, main) : main;
      if (!info) continue;
      info.count++;
      info.commands.push(c);
      c.kindInfo = kind;
    }
  }
  // ОпределитьИмяКоманды: Идентификатор, or a counter shared by the form; a taken name
  // moves on to the counter. Commands the code surely adds take their names first:
  // a conditional one that turns out absent in the base must not push them aside
  // (two report variants of one Менеджер share their Авто_ id).
  let counter = 0;
  const taken = new Set();
  const commandName = (group, id) => {
    const free = (n) => !itemNode(an, n) && !an.createdCommands.has(n.toLowerCase()) && !taken.has(n.toLowerCase());
    let name = id && VALID_ID.test(id) ? group + '__' + id : group + '__' + (++counter);
    while (!free(name)) name = group + '__' + (++counter);
    taken.add(name.toLowerCase());
    return name;
  };
  const groupOf = (info, c) => {
    const imp = text(prop(c.row, 'важность'));
    return (imp && info.groups[imp]) || info.defaultGroup;
  };
  const names = new Map();
  const sure = (c) => (c.cond || []).every((x) => an.cond.includes(x));
  for (const pass of [true, false])
    for (const info of submenus)
      for (const c of info.commands) if (sure(c) === pass) names.set(c, commandName(groupOf(info, c).name, c.id));
  for (const info of submenus) {
    for (const c of info.commands) {
      const group = groupOf(info, c);
      const name = names.get(c);
      const src = c.row.srcEffect;
      const where = src ? { module: src.src, line: src.line } : null;
      const origin = src && /^[^/]+:/.test(src.src) ? src.src.split(':')[0] : '';
      const display = enumProp(c.row, 'отображениекнопки') || 'ОтображениеКнопки.КартинкаИТекст';
      const picture = enumProp(c.row, 'картинка');
      const extra = { bsp: c.kindInfo.title, title: c.title, ...(origin ? { origin } : {}) };
      addCommand(an, node, ATTACHED, name, c.title, c.cond, where, extra);
      const onBar = c.kind === 'КоманднаяПанель';
      const single = info.count === 1 && group.parent !== an.model.root && !onBar;
      const allActions = boolProp(c.row, 'толькововсехдействиях');
      const props = {
        Заголовок: c.title,
        ПоложениеВКоманднойПанели: allActions ? 'ПоложениеКнопкиВКоманднойПанели.ВДополнительномПодменю' : 'ПоложениеКнопкиВКоманднойПанели.ВКоманднойПанелиИВДополнительномПодменю',
      };
      if (single) {
        // One command with a short title is a button in place of the submenu.
        const pic = picture || info.picture;
        props.Отображение = c.title.length <= 35 && info.display !== 'ОтображениеКнопки.Картинка' ? 'ОтображениеКнопки.КартинкаИТекст' : 'ОтображениеКнопки.Картинка';
        if (pic) props.Картинка = pic;
      } else {
        props.Отображение = info.node === bar && c.title.length > 35 && picture ? 'ОтображениеКнопки.Картинка' : display;
        if (picture) props.Картинка = picture;
      }
      const parent = single ? info.node.parent : group;
      addItem(an, node, ATTACHED, name, 'КнопкаФормы', parent, props, c.cond, { ...extra, ...(single ? { before: info.node.name } : {}) }, where);
      // Visibility conditions are checked on the client when the form updates its
      // commands (ОбновитьКоманды; after opening through НачатьОбновлениеКоманд), over
      // the data then: kept with the path they were added on.
      const conditions = prop(c.row, 'условиявидимости');
      if (conditions && conditions.k === 'array' && conditions.items.length) (an.commandConditions ||= []).push({ name, title: c.title, cond: c.cond, conditions, path: [...an.cond] });
    }
  }
  // Every submenu of several commands gets a hidden placeholder for when all are hidden.
  for (const info of submenus) {
    if (info.count < 2 || info.node === bar) continue;
    const name = info.node.name + 'Заглушка';
    if (itemNode(an, name)) continue;
    if (!an.createdCommands.has('командадлявыводавпустоеподменю')) addCommand(an, node, ATTACHED, 'КомандаДляВыводаВПустоеПодменю', '(нет)');
    addItem(an, node, ATTACHED, name, 'КнопкаФормы', info.node,
      { Видимость: false, Доступность: false, ПоложениеВКоманднойПанели: 'ПоложениеКнопкиВКоманднойПанели.ВКоманднойПанели' });
  }
  // A new submenu whose every command is there only under a condition is there
  // only when one of them is (ВывестиКоманды outputs no empty submenu).
  for (const info of submenus) {
    if (!info.commands.length || info.commands.some((c) => !c.cond.length)) continue;
    const common = info.commands[0].cond.filter((x) => info.commands.every((c) => c.cond.includes(x)));
    const cond = common.length ? common : ['есть доступные команды подменю «' + info.node.name + '»'];
    // The submenu itself when it is new; the importance groups it got in any case.
    const names = new Set([...(info.node.created ? [info.node.name] : []), ...Object.values(info.groups).map((g) => g.name), info.node.name + 'Заглушка'].map((x) => x.toLowerCase()));
    for (const e of an.effects) {
      if (e.op !== 'addItem' || !names.has(String(e.name).toLowerCase()) || e.cond.length) continue;
      e.cond = [...cond];
      const n = itemNode(an, e.name);
      if (n && n.created) n.cond = [...cond];
    }
  }
}

// ЗарегистрироватьПодменю: the form's submenu or a new one from the kind; its
// importance groups (existing <Подменю>Важное... or new button groups).
function registerSubmenu(an, node, name, template, bar, fallback) {
  if (!name) {
    if (!template) return fallback;
    return { node: bar, groups: {}, defaultGroup: bar, count: 0, commands: [], picture: null, display: null };
  }
  let sub = itemNode(an, name);
  const groups = {};
  let defaultGroup;
  let count = 0;
  let picture = template ? template.picture : fallback ? fallback.picture : null;
  let title;
  if (!sub) {
    if (!template) return fallback;
    const kind = template.groupKind ? GROUP_KIND[template.groupKind.split('.')[1].toLowerCase()] || 'Popup' : 'Popup';
    title = template.title;
    sub = addItem(an, node, ATTACHED, name, 'ГруппаФормы', bar, {
      groupKind: kind, Заголовок: title, ...(template.display ? { Отображение: template.display } : {}), ...(kind === 'Popup' && template.picture ? { Картинка: template.picture } : {}),
    }, [], { bsp: template.title });
    defaultGroup = sub;
  } else {
    defaultGroup = sub;
    const t = sub.props && sub.props.get('заголовок');
    title = t && t.k === 'str' ? t.v : template ? template.title : name;
    count = buttonCount(sub);
    for (const g of sub.children) {
      if (g.type !== 'ГруппаФормы') continue;
      let short = g.name;
      if (short.toLowerCase().startsWith(name.toLowerCase())) {
        short = short.slice(name.length);
        if (short.toLowerCase() === 'обычное') defaultGroup = g;
      }
      groups[short] = g;
    }
  }
  for (const imp of IMPORTANCE) {
    if (groups[imp]) continue;
    groups[imp] = addItem(an, node, ATTACHED, name + imp, 'ГруппаФормы', sub,
      { groupKind: 'ButtonGroup', Заголовок: title + ' (' + IMPORTANCE_TITLE[imp] + ')' });
    if (imp === 'Обычное') defaultGroup = groups[imp];
  }
  return { node: sub, groups, defaultGroup, count, commands: [], picture, display: template ? template.display : null };
}

// MD5 of a string's UTF-8 bytes, hex (ОбщегоНазначения.КонтрольнаяСуммаСтрокой gives it upper case).
function md5(s) {
  const bytes = [...new TextEncoder().encode(s)];
  const n = bytes.length;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const bits = n * 8;
  for (let i = 0; i < 8; i++) bytes.push(i < 4 ? (bits >>> (8 * i)) & 0xff : i === 4 ? Math.floor(bits / 2 ** 32) & 0xff : 0);
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
  const R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let off = 0; off < bytes.length; off += 64) {
    const M = Array.from({ length: 16 }, (_, i) => bytes[off + 4 * i] | (bytes[off + 4 * i + 1] << 8) | (bytes[off + 4 * i + 2] << 16) | (bytes[off + 4 * i + 3] << 24));
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      const r = i >> 4;
      const f = r === 0 ? (b & c) | (~b & d) : r === 1 ? (d & b) | (~d & c) : r === 2 ? b ^ c ^ d : c ^ (b | ~d);
      const g = r === 0 ? i : r === 1 ? (5 * i + 1) % 16 : r === 2 ? (3 * i + 5) % 16 : (7 * i) % 16;
      const t = d;
      d = c;
      c = b;
      const x = (a + f + K[i] + M[g]) | 0;
      const sh = R[r * 4 + (i % 4)];
      b = (b + ((x << sh) | (x >>> (32 - sh)))) | 0;
      a = t;
    }
    a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
  }
  return [a0, b0, c0, d0].map((w) => [0, 8, 16, 24].map((sh) => ((w >>> sh) & 0xff).toString(16).padStart(2, '0')).join('')).join('');
}

// ---------- items created by BSP subsystems ----------

const ROOT = '(форма)';
const ENUM_TEXT = /^[\p{L}]+\.[\p{L}\d_]+$/u;
// Properties whose values are platform values (ВидГруппыФормы.Подменю,
// БиблиотекаКартинок.Печать2); any other text is a string, a title such as «Доп.реквизит» too.
const ENUM_PROPS = new Set(['вид', 'отображение', 'картинка', 'положениевкоманднойпанели', 'положениезаголовка', 'группировка', 'отображениеподсказки']);

function strField(an, v, name) {
  const s = v && an.force(v);
  const f = s && s.k === 'struct' && s.map.get(name);
  const x = f && an.force(f.value);
  return x && x.k === 'str' ? x.v : null;
}

function itemNode(an, name) {
  const n = an.model.items.get(name.toLowerCase());
  return n && !n.missing ? n : null;
}

// A created item: in the model (the code that follows finds it) and as an effect.
// extra: more fields of the effect (before: the sibling it goes in front of;
// origin: the extension whose code gave it); where: the code it comes from.
function addItem(an, node, adapter, name, type, parent, props, cond = [], extra = {}, where = null) {
  const n = { name, tag: props.groupKind || null, type, parent, children: [], fromXml: false, created: true, cond, props: new Map() };
  const at = extra.before ? parent.children.findIndex((c) => c.name.toLowerCase() === extra.before.toLowerCase()) : -1;
  if (at >= 0) parent.children.splice(at, 0, n); else parent.children.push(n);
  an.model.items.set(name.toLowerCase(), n);
  an.emitAt({ op: 'addItem', name, itemType: type, ...(props.groupKind ? { groupKind: props.groupKind } : {}),
    parent: parent === an.model.root ? ROOT : parent.name, before: null, origin: 'bsp', bspAdapter: adapter, ...extra }, node, cond, where);
  for (const [prop, value] of Object.entries(props)) if (prop !== 'groupKind' && value != null) setProp(an, node, adapter, name, prop, value, cond, where, extra.origin);
  return n;
}

function setProp(an, node, adapter, item, prop, value, cond = [], where = null, origin = 'bsp') {
  const v = typeof value === 'boolean' ? { k: 'bool', v: value }
    : ENUM_PROPS.has(prop.toLowerCase()) && ENUM_TEXT.test(value) ? { k: 'enum', text: value } : { k: 'str', v: String(value) };
  const n = an.model.items.get(item.toLowerCase());
  if (n && n.props) n.props.set(prop.toLowerCase(), v);
  const shown = v.k === 'bool' ? (value ? 'Истина' : 'Ложь') : v.k === 'enum' ? value : JSON.stringify(value);
  an.emitAt({ op: 'setProp', item, prop, value: shown, known: true, origin: origin || 'bsp', bspAdapter: adapter }, node, cond, where);
}

function addAttribute(an, node, adapter, name, type, title) {
  an.emitAt({ op: 'addAttribute', name, type, path: null, title, origin: 'bsp', bspAdapter: adapter }, node, []);
  an.model.attributes.set(name.toLowerCase(), { name, main: false, dynamic: true });
}

function addCommand(an, node, adapter, name, title, cond = [], where = null, extra = {}) {
  an.commandRef(name).node.created = true;
  const origin = extra.origin || 'bsp';
  an.emitAt({ op: 'addCommand', name, origin, bspAdapter: adapter }, node, cond, where);
  an.emitAt({ op: 'setCommandProp', command: name, prop: 'Заголовок', value: JSON.stringify(title), origin, bspAdapter: adapter }, node, cond, where);
}

// A button of a command in the form's command bar (or the given group), in the More menu.
function addMenuButton(an, node, adapter, name, title, target) {
  if (!target || itemNode(an, name)) return;
  addCommand(an, node, adapter, name, title);
  addItem(an, node, adapter, name, 'КнопкаФормы', target, { ПоложениеВКоманднойПанели: 'ПоложениеКнопкиВКоманднойПанели.ВДополнительномПодменю' });
}

const commandBar = (an) => an.model.root.children.find((c) => c.tag === 'AutoCommandBar');

// The placement group: the form's own, or a new one at the end of the form.
function placementGroup(an, node, adapter, name, title) {
  if (!name) return an.model.root;
  return itemNode(an, name) || addItem(an, node, adapter, name, 'ГруппаФормы', an.model.root,
    { groupKind: 'UsualGroup', Заголовок: title, Группировка: 'ГруппировкаПодчиненныхЭлементовФормы.Вертикальная' });
}

const safeName = (s) => String(s).replace(/[^\p{L}\p{Nd}_]/gu, '_');

function ownerParts(an) {
  const parts = an.formName.split('.');
  return parts.length === 4 ? parts : null;
}

// The type of an additional attribute in the data set -> a form attribute type.
function propertyType(t) {
  const m = /^(Справочник|Документ|Перечисление)\.(.+)$/.exec(String(t || ''));
  if (m) return m[1] + 'Ссылка.' + m[2];
  return ['Строка', 'Число', 'Булево', 'Дата'].includes(t) ? t : 'Строка';
}

function properties(an, params, node) {
  const A = 'properties';
  const meta = an.ownerMeta();
  if (!meta) return undefined;
  const place = strField(an, params, 'имяэлементадляразмещения') || '';
  if (!meta.tabular.some((t) => t.name.toLowerCase() === 'дополнительныереквизиты')
    || an.mocks.options.get('использоватьдополнительныереквизитыисведения') === false) {
    // Properties are not used: BSP hides the placement group.
    if (place && itemNode(an, place)) setProp(an, node, A, itemNode(an, place).name, 'Видимость', false);
    return { k: 'undef' };
  }
  const group = placementGroup(an, node, A, place, 'Дополнительные реквизиты');
  // No additional attributes of the object's set on a page (deferred
  // initialization): the page is hidden and gets an explanation decoration (seen
  // live on new catalog items of AT); a usual group stays as it is (documents of AT).
  // The data set's properties decide it; without them it depends on the data.
  const list = an.mocks.properties;
  // ПодготовитьФормуДляОтложеннойИнициализации: the explanation goes into the
  // group when it is a page or lies on one; a page left with nothing else is hidden.
  let page = group && group !== an.model.root ? group : null;
  while (page && page.tag !== 'Page') page = page.parent;
  if (page && (!list || !list.length)) {
    const cond = list ? [] : ['у объекта нет дополнительных реквизитов (раздел properties набора данных)'];
    if (group.tag === 'Page') setProp(an, node, A, group.name, 'Видимость', false, cond);
    if (!itemNode(an, 'Свойства_ПустаяДекорация')) {
      addItem(an, node, A, 'Свойства_ПустаяДекорация', 'ДекорацияФормы', group, {
        Заголовок: 'Для отображения дополнительных реквизитов разместите группу «' + group.name + '» не первым элементом в группе страниц (меню Еще - Изменить форму).',
      }, cond);
    }
  }
  if (an.mocks.fullRights) {
    const barName = strField(an, params, 'имяэлементакоманднойпанели');
    addMenuButton(an, node, A, 'РедактироватьСоставДополнительныхРеквизитов', 'Изменить состав дополнительных реквизитов',
      (barName && itemNode(an, barName)) || commandBar(an));
  }
  for (const p of an.mocks.properties || []) {
    if (!p || !p.name) continue;
    const name = 'ДополнительныйРеквизитЗначение_' + safeName(p.name);
    if (itemNode(an, name)) continue;
    const type = propertyType(p.type);
    const title = p.title || p.name;
    const flag = type === 'Булево';
    addAttribute(an, node, A, name, type, title);
    addItem(an, node, A, name, 'ПолеФормы', group, {
      Вид: flag ? 'ВидПоляФормы.ПолеФлажка' : 'ВидПоляФормы.ПолеВвода',
      ПутьКДанным: name,
      Заголовок: title,
      ПоложениеЗаголовка: flag ? 'ПоложениеЗаголовкаЭлементаФормы.Право' : 'ПоложениеЗаголовкаЭлементаФормы.Лево',
    });
  }
  return { k: 'undef' };
}

// The predefined kinds of a group of Справочник.ВидыКонтактнойИнформации:
// [{ id, name, title }], null when the group is not predefined.
function predefinedKinds(source, groupName) {
  const xml = source.read('', 'Catalogs/ВидыКонтактнойИнформации/Ext/Predefined.xml');
  const at = xml ? xml.indexOf('<Name>' + groupName + '</Name>') : -1;
  if (at < 0) return null;
  const open = xml.lastIndexOf('<Item ', at);
  const re = /<(\/?)Item\b[^>]*>/g;
  re.lastIndex = open;
  let depth = 0, end = xml.length, m;
  while ((m = re.exec(xml))) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) { end = m.index; break; }
  }
  const kinds = [];
  for (const k of xml.slice(open, end).matchAll(/<Item id="([^"]+)">\s*<Name>([^<]+)<\/Name>\s*<Code\s*\/?>(?:[^<]*<\/Code>)?\s*<Description>([^<]*)<\/Description>\s*<IsFolder>false<\/IsFolder>/g))
    kinds.push({ id: k[1], name: k[2], title: k[3] });
  return kinds;
}

function contactInformation(an, params, node) {
  const A = 'contacts';
  const parts = ownerParts(an);
  if (!parts) return undefined;
  const p = params && an.force(params);
  const place = (p && p.k === 'str' ? p.v : strField(an, params, 'имяэлементадляразмещения')) || 'ГруппаКонтактнаяИнформация';
  const own = predefinedKinds(an.index.source, parts[0] + parts[1]) || [];
  const listed = an.mocks.contactKinds;
  if (!listed && !own.length) return undefined;
  // The data set lists the kinds shown: predefined ones by name, others as given.
  const kinds = listed
    ? listed.map((k) => (typeof k === 'string' ? { name: k } : k)).filter((k) => k && k.name)
      .map((k) => ({ ...own.find((o) => o.name.toLowerCase() === k.name.toLowerCase()), ...k }))
    : own;
  const outer = placementGroup(an, node, A, place, 'Контактная информация');
  const groupProps = (title, grouping = 'Вертикальная') => ({ groupKind: 'UsualGroup', Заголовок: title, ОтображатьЗаголовок: false,
    Отображение: 'ОтображениеОбычнойГруппы.Нет', Группировка: 'ГруппировкаПодчиненныхЭлементовФормы.' + grouping });
  const valuesAndCommands = itemNode(an, 'ГруппаЗначенияКомандыКИ' + place)
    || addItem(an, node, A, 'ГруппаЗначенияКомандыКИ' + place, 'ГруппаФормы', outer, groupProps('Значения контактной информации'));
  const values = itemNode(an, 'ГруппаЗначенияКИ' + place)
    || addItem(an, node, A, 'ГруппаЗначенияКИ' + place, 'ГруппаФормы', valuesAndCommands, groupProps('Значения и команды контактной информации'));
  // ОтложеннаяИнициализация: the fields come when their page is opened; a page
  // with nothing on it would be hidden, so it gets a placeholder decoration.
  const flag = p && p.k === 'struct' && p.map.get('отложеннаяинициализация') ? an.force(p.map.get('отложеннаяинициализация').value) : null;
  if (flag && flag.k === 'bool' && flag.v) {
    if (outer && outer.tag === 'Page' && !itemNode(an, 'КонтактнаяИнформацияЗаглушка')) {
      addItem(an, node, A, 'КонтактнаяИнформацияЗаглушка', 'ДекорацияФормы', outer, {
        Заголовок: 'Для отображения контактной информации разместите группу «' + place + '» не первым элементом в группе страниц (меню Еще - Изменить форму).',
      });
    }
    return { k: 'undef' };
  }
  for (const k of kinds) {
    const title = k.title || k.name;
    // BSP: КонтактнаяИнформацияПоле + the kind's UUID ("-" -> "x") + the row number.
    const name = 'КонтактнаяИнформацияПоле' + (k.id ? k.id.replace(/-/g, 'x') + '1' : safeName(k.name));
    if (itemNode(an, name)) continue;
    addAttribute(an, node, A, name, 'Строка(1500)', title);
    const row = addItem(an, node, A, 'Группа' + name, 'ГруппаФормы', values, groupProps(title, 'ГоризонтальнаяВсегда'));
    addItem(an, node, A, name, 'ПолеФормы', row, {
      Вид: 'ВидПоляФормы.ПолеВвода', ПутьКДанным: name, Заголовок: title,
      ПоложениеЗаголовка: 'ПоложениеЗаголовкаЭлементаФормы.Лево',
    });
  }
  return { k: 'undef' };
}

// Items BSP locks by ТолькоПросмотр (others by Доступность).
const EDIT_TAGS = /^(InputField|CheckBoxField|RadioButtonField|PeriodField|TrackBarField|CalendarField|TextDocumentField|SpreadSheetDocumentField|FormattedDocumentField|PictureField|Table)$/;

// The items of the resulting form (the configuration's with the extensions'
// changes): name (lower) -> { tag, path }. Form.xml binds standard attributes
// in English (Объект.Code); the path names them as the code does (Объект.Код).
const STD_ATTRS = { number: 'Номер', date: 'Дата', code: 'Код', description: 'Наименование', owner: 'Владелец', parent: 'Родитель',
  posted: 'Проведен', deletionmark: 'ПометкаУдаления' };
function itemPaths(an) {
  const out = new Map();
  for (const [lname, n] of an.model.items) {
    if (!n.fromXml) continue;
    const path = String(n.dataPath || '').replace(/\.([A-Za-z]+)$/, (m, x) => (STD_ATTRS[x.toLowerCase()] ? '.' + STD_ATTRS[x.toLowerCase()] : m));
    out.set(lname, { tag: n.tag, path });
  }
  return out;
}

function lockAttributes(an, groupForButton, buttonTitle, node) {
  const A = 'lock';
  const parts = ownerParts(an);
  const collection = parts && COLLECTION[parts[0].toLowerCase()];
  const manager = collection && an.index.managerModule(collection, parts[1]);
  const entry = manager && manager.get('получитьблокируемыереквизитыобъекта');
  if (!entry || !(entry.base || entry.ext || entry.change || entry.instead.length)) return undefined;
  const result = an.force(an.invokeEntry(manager, entry, [], false, node));
  if (!result || result.k !== 'array') return undefined;
  // "Реквизит[;Элемент,...][;Группа]" or a НовыйБлокируемыйРеквизит structure.
  const locked = [];
  for (const v0 of result.items) {
    const v = an.force(v0);
    if (v.k === 'str') {
      const [attr, items] = v.v.split(';');
      locked.push({ name: attr.trim(), items: (items || '').split(',').map((s) => s.trim()).filter(Boolean) });
    } else if (v.k === 'struct') {
      const f = v.map.get('элементыформы');
      const arr = f && an.force(f.value);
      locked.push({ name: strField(an, v, 'имя') || '', items: arr && arr.k === 'array' ? arr.items.map((x) => an.force(x)).filter((x) => x.k === 'str').map((x) => x.v) : [] });
    }
  }
  if (!locked.some((l) => l.name)) return { k: 'undef' };
  if (an.mocks.fullRights) {
    const g = groupForButton && an.force(groupForButton);
    const t = buttonTitle && an.force(buttonTitle);
    addMenuButton(an, node, A, 'РазрешитьРедактированиеРеквизитовОбъекта', t && t.k === 'str' && t.v ? t.v : 'Разрешить редактирование реквизитов',
      g && g.k === 'item' ? g.node : commandBar(an));
  }
  // A new object is editable; an unknown one is locked on condition.
  const ref = an.dataValue('Объект.Ссылка');
  if (ref.k === 'undef' || (ref.k === 'mdenum' && /\.(ПустаяСсылка|EmptyRef)$/i.test(ref.text))) return { k: 'undef' };
  const cond = ref.k === 'data' ? ['ЗначениеЗаполнено(Объект.Ссылка)'] : [];
  const paths = itemPaths(an);
  const done = new Set();
  const lock = (lname, explicit) => {
    const n = itemNode(an, lname);
    if (!n || done.has(lname)) return;
    const info = paths.get(lname);
    const edit = !!(info && EDIT_TAGS.test(info.tag));
    if (!edit && !explicit) return;
    done.add(lname);
    setProp(an, node, A, n.name, edit ? 'ТолькоПросмотр' : 'Доступность', edit, cond);
  };
  for (const l of locked) {
    if (!l.name) continue;
    for (const it of l.items) lock(it.toLowerCase(), true);
    const attr = l.name.toLowerCase();
    for (const [lname, info] of paths) {
      const p = info.path.toLowerCase().split('.').filter(Boolean);
      if ((p.length === 2 && p[0] === 'объект' && p[1] === attr) || (p.length === 1 && p[0] === attr)) lock(lname, false);
    }
  }
  return { k: 'undef' };
}

function closingDates(an, node) {
  const flag = an.options.mocks && an.options.mocks.changeProhibited;
  if (typeof flag !== 'boolean') return undefined;
  if (flag) an.emitAt({ op: 'setFormProp', prop: 'ТолькоПросмотр', value: 'Истина', origin: 'bsp', bspAdapter: 'closingDates' }, node, []);
  return { k: 'bool', v: false };
}
