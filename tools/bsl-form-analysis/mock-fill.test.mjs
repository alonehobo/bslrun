// The mocks of a run filled from a base (mock-fill.mjs), over a base made up here: what is asked, when it stops, what is cut.
import test from 'node:test';
import assert from 'node:assert/strict';
import './bsl-query-schema-node.mjs';
import { ConfigIndex } from './config-index.mjs';
import { mockValue, packMocks, unpackMocks } from './mocks.mjs';
import { needHolds } from './mock-needs.mjs';
import { fillKnown, fillLinkRef, fillStep, fillTake } from './mock-fill.mjs';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { evaluateFilled, hostRun } from './code-run.mjs';
import { mountLoose, wrapFragment, LOOSE_REL } from './external-module.mjs';

const id = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const ref = (kind, n) => kind + '.' + id(n);
const field = (tag, name, type) => `<${tag} uuid="1"><Properties><Name>${name}</Name><Type><v8:Type>${type}</v8:Type></Type></Properties></${tag}>`;
const object = (tag, name, props, children) => `<MetaDataObject><${tag} uuid="1"><Properties><Name>${name}</Name>${props}</Properties><ChildObjects>${children}</ChildObjects></${tag}></MetaDataObject>`;
const FILES = {
  'Configuration.xml': '<MetaDataObject><Configuration uuid="1"><Properties><Name>Проба</Name></Properties><ChildObjects><Catalog>Товары</Catalog><Catalog>Виды</Catalog><Document>Заказ</Document><InformationRegister>Цены</InformationRegister><AccumulationRegister>Запасы</AccumulationRegister><Constant>Валюта</Constant></ChildObjects></Configuration></MetaDataObject>',
  'Catalogs/Товары.xml': object('Catalog', 'Товары', '<Hierarchical>true</Hierarchical><HierarchyType>HierarchyFoldersAndItems</HierarchyType>', field('Attribute', 'Вид', 'cfg:CatalogRef.Виды') + field('Attribute', 'Вес', 'xs:decimal')),
  'Catalogs/Виды.xml': object('Catalog', 'Виды', '', field('Attribute', 'Ставка', 'xs:decimal')),
  'Documents/Заказ.xml': object('Document', 'Заказ', '', field('Attribute', 'Склад', 'xs:string')
    + `<TabularSection uuid="1"><Properties><Name>Строки</Name></Properties><ChildObjects>${field('Attribute', 'Товар', 'cfg:CatalogRef.Товары')}${field('Attribute', 'Количество', 'xs:decimal')}</ChildObjects></TabularSection>`),
  'Documents/Заказ/Ext/ObjectModule.bsl': 'Функция Момент() Экспорт\n\tМоментВремени = МоментВремени();\n\tВозврат МоментВремени.Дата;\nКонецФункции',
  'InformationRegisters/Цены.xml': object('InformationRegister', 'Цены', '<InformationRegisterPeriodicity>Day</InformationRegisterPeriodicity><WriteMode>Independent</WriteMode>', field('Dimension', 'Товар', 'cfg:CatalogRef.Товары') + field('Resource', 'Цена', 'xs:decimal')),
  'InformationRegisters/Цены/Ext/RecordSetModule.bsl': 'Процедура ПередЗаписью(Отказ, Замещение)\n\tДаты = ВыгрузитьКолонку("Период"); Если Даты.Количество() <> Количество() Тогда Отказ = Истина; КонецЕсли;\n\tС = Получить(0); Если С.Цена = 100 Тогда С.Цена = С.Цена + День(Даты[0]); КонецЕсли;\nКонецПроцедуры',
  'AccumulationRegisters/Запасы.xml': object('AccumulationRegister', 'Запасы', '<RegisterType>Balance</RegisterType>', field('Dimension', 'Товар', 'cfg:CatalogRef.Товары') + field('Resource', 'Количество', 'xs:decimal')),
  'Constants/Валюта.xml': object('Constant', 'Валюта', '<Type><v8:Type>xs:string</v8:Type></Type>', ''),
};
const GOODS = 'Справочники.Товары', KINDS = 'Справочники.Виды', ORDER = ref('Документы.Заказ', 1);
function baseData(goods = 500) {
  const at = (n) => '2026-01-' + String(n).padStart(2, '0') + 'T00:00:00';
  return {
    'Справочник.Товары': Array.from({ length: goods }, (_, i) => ({ Ссылка: ref(GOODS, i), Наименование: 'Товар ' + i, Код: String(i), Вид: ref(KINDS, i % 7), Вес: i })),
    'Справочник.Виды': Array.from({ length: 7 }, (_, i) => ({ Ссылка: ref(KINDS, i), Наименование: 'Вид ' + i, Ставка: 10 + i })),
    'Документ.Заказ': [{ Ссылка: ORDER, Номер: '1', Дата: '2026-01-20T12:00:00', Склад: 'Основной', Проведен: true }],
    'Документ.Заказ.Строки': [1, 2].map((n) => ({ Ссылка: ORDER, НомерСтроки: n, Товар: ref(GOODS, n), Количество: n * 10 })),
    'РегистрСведений.Цены': Array.from({ length: goods }, (_, i) => [5, 15, 25].map((d) => ({ Период: at(d), Товар: ref(GOODS, i), Цена: i * 100 + d }))).flat(),
    'РегистрНакопления.Запасы': Array.from({ length: goods }, (_, i) => [[3, 'Приход', 50], [18, 'Расход', 20], [28, 'Приход', 5]].map(([d, kind, q], n) => ({ Период: at(d), Регистратор: ref('Документы.Заказ', 1000 + n), НомерСтроки: i + 1, Активность: true, ВидДвижения: 'ВидДвиженияНакопления.' + kind, Товар: ref(GOODS, i), Количество: q }))).flat(),
  };
}
const KEYS = { 'РегистрСведений.Цены': ['Период', 'Товар'], 'РегистрНакопления.Запасы': ['Регистратор', 'НомерСтроки'], 'Документ.Заказ.Строки': ['Ссылка', 'НомерСтроки'] };
const TABLE_OF = { 'Справочники': 'Справочник', 'Документы': 'Документ' };

// The base: answers needs as native/mock-code.h does.
function fakeBase(data, { rows: limit = 1000, constants = {} } = {}) {
  const asked = [];
  const rowMap = (r) => new Map(Object.entries(r).map(([k, v]) => [k.toLowerCase(), mockValue(v)]));
  const answer = (needs) => {
    asked.push(needs);
    const out = { tables: {}, keys: {}, constants: {}, read: [], closed: [], balances: [] };
    const give = (table, list) => { out.keys[table] = KEYS[table] || ['Ссылка']; (out.tables[table] ||= []).push(...structuredClone(list)); };
    for (const n of needs) {
      if (n.kind === 'object') { const [k, name] = n.ref.split('.'), t = TABLE_OF[k] + '.' + name; const own = (data[t] || []).filter((r) => r.Ссылка === n.ref); give(t, own); out.read.push({ rows: own.length, ...(own.length ? {} : { error: 'объекта нет в базе' }) }); continue; }
      if (n.name) { if (n.name in constants) out.constants[n.name] = constants[n.name]; out.read.push({ rows: 1 }); continue; }
      const all = data[n.table];
      if (!all) { out.read.push({ rows: 0, error: 'Нет таблицы ' + n.table }); continue; }
      let found = all.filter((r) => needHolds(rowMap(r), n.conds));
      if (n.top) found = found.sort((a, b) => n.order.reduce((c, o) => c || (a[o.f] < b[o.f] ? -1 : a[o.f] > b[o.f] ? 1 : 0) * (o.desc ? -1 : 1), 0)).slice(0, n.top);
      const day = (r) => r.Период.replace(/\D/g, '');
      if (n.at) found = found.filter((r) => day(r) < n.at.date || (day(r) === n.at.date && !n.at.shut && n.kind === 'slice'));
      if (n.kind === 'slice') { const last = new Map(); for (const r of found) if (!last.has(r.Товар) || day(last.get(r.Товар)) < day(r)) last.set(r.Товар, r); found = [...last.values()]; }
      if (n.kind === 'balance' && found.length > limit) {
        const sums = new Map();
        for (const r of found) sums.set(r.Товар, (sums.get(r.Товар) || 0) + (/Расход/.test(r.ВидДвижения) ? -r.Количество : r.Количество));
        out.balances.push({ table: n.table, dims: ['Товар'], resources: ['Количество'], at: n.at, conds: n.conds, rows: [...sums].map(([t, q]) => ({ Товар: t, Количество: q })), recorder: 'Документы.Заказ.00000000-0000-0000-0000-000000000001' });
        out.read.push({ rows: sums.size }); continue;
      }
      if (n.kind === 'balance') out.closed.push({ table: n.table, dims: ['Товар'], rows: found.map((r) => ({ Товар: r.Товар })) });
      // Of many rows a query is given the fields it names, as the host gives them.
      const narrow = n.fields && found.length > 50;
      give(n.table, found.slice(0, limit).map((r) => (narrow ? Object.fromEntries(Object.entries(r).filter(([k]) => n.fields.includes(k.toLowerCase()))) : r)));
      out.read.push({ rows: Math.min(found.length, limit), ...(found.length > limit ? { truncated: true } : {}), ...(narrow ? { narrow: true } : {}) });
    }
    return out;
  };
  return { asked, answer, start: () => ({ start: true, mocks: { tables: { 'Константы': [{}] } }, summary: { rows: {} } }) };
}
const indexOf = (code) => {
  const source = { extensions: [], read: (o, rel) => FILES[rel] ?? null, commonModules: () => [] }, fragment = wrapFragment(code), loose = mountLoose(source, { context: 'server' });
  return { index: new ConfigIndex(Object.assign(Object.create(loose), { read: (o, rel) => (o === '' && rel === LOOSE_REL ? fragment.text : loose.read(o, rel)) })), shift: fragment.shift };
};
const sorted = (x) => (Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
function fill(code, base, { args = {}, mocks, mocks_base, ...options } = {}) {
  const { index, shift } = indexOf(code);
  let state, answer, step, guard = 0;
  do {
    step = hostRun(index, { rel: LOOSE_REL, owner: '', shift, args, mocks, mocks_base, fill: options, fill_state: state, fill_answer: answer }).fill;
    if (step.action !== 'read') break;
    answer = JSON.parse(JSON.stringify(step.start ? base.start() : base.answer(step.needs)));
    state = sorted(step.state);   // as the host does, whose objects keep their keys sorted
  } while (++guard < 100);
  return step;
}
const query = (text, params = '', tail = 'Возврат З.Выполнить().Выгрузить().Количество();') => `Функция Проба(Ссылка)\nЗ = Новый Запрос("${text.replace(/"/g, '""')}");\nЗ.УстановитьПараметр("Ссылка", Ссылка);\n${params}\n${tail}\nКонецФункции`;
const counts = (step) => Object.fromEntries(Object.entries(step.state.mocks.tables).filter(([k]) => k !== 'Константы').map(([k, v]) => [k, v.length]));

test('a large table is read by the values of a temporary table and attributes by references', () => {
  const base = fakeBase(baseData());
  const step = fill(query('ВЫБРАТЬ С.Товар КАК Товар, С.Количество КАК Количество ПОМЕСТИТЬ ВТ ИЗ Документ.Заказ.Строки КАК С ГДЕ С.Ссылка = &Ссылка; ВЫБРАТЬ ВТ.Товар.Вид.Ставка КАК Ставка, Ц.Цена КАК Цена ИЗ РегистрСведений.Цены.СрезПоследних(&Дата, Товар В (ВЫБРАТЬ ВТ.Товар ИЗ ВТ КАК ВТ)) КАК Ц ВНУТРЕННЕЕ СОЕДИНЕНИЕ ВТ КАК ВТ ПО Ц.Товар = ВТ.Товар УПОРЯДОЧИТЬ ПО Цена',
    'З.МенеджерВременныхТаблиц = Новый МенеджерВременныхТаблиц; З.УстановитьПараметр("Дата", \'20260120\');', 'Т = З.Выполнить().Выгрузить(); Возврат "" + Т[0].Ставка + "/" + Т[0].Цена + "/" + Т[1].Ставка + "/" + Т[1].Цена;'), base, { args: { Ссылка: ORDER } });
  assert.equal(step.report.stopped, 'complete', JSON.stringify(step.report));
  assert.equal(step.result.status, 'done', JSON.stringify(step.result.questions));
  assert.equal(step.result.value.text, '11/115/12/215');
  assert.deepEqual(counts(step), { 'Документ.Заказ.Строки': 2, 'РегистрСведений.Цены': 2, 'Справочник.Товары': 2, 'Справочник.Виды': 2 });
  assert.equal(step.report.truncated, undefined);
  assert.ok(step.report.passes.length >= 3 && step.report.passes[0].start);
});

test('a table with no filter is cut by the limit and said so', () => {
  const step = fill(query('ВЫБРАТЬ Т.Ссылка КАК Ссылка ИЗ Справочник.Товары КАК Т'), fakeBase(baseData(), { rows: 100 }), { args: { Ссылка: ORDER }, rows: 100 });
  assert.equal(step.report.stopped, 'complete');
  assert.equal(counts(step)['Справочник.Товары'], 100);
  assert.deepEqual(step.report.truncated.map((t) => t.table), ['Справочник.Товары']);
  assert.match(step.report.truncated[0].note, /отбора в запросе нет/);
});

test('it stops when a pass adds nothing, by the number of passes and by the time', () => {
  // A need of its own in every run: a new value each time.
  const code = 'Функция Проба(Ссылка)\nЗ = Новый Запрос("ВЫБРАТЬ Т.Вес КАК Вес ИЗ Справочник.Товары КАК Т ГДЕ Т.Код = &К"); З.УстановитьПараметр("К", "нет" + Новый УникальныйИдентификатор()); Возврат З.Выполнить().Пустой();\nКонецФункции';
  const none = fakeBase(baseData());
  let step = fill(code, none, { args: { Ссылка: ORDER } });
  assert.ok(['no-progress', 'complete'].includes(step.report.stopped));
  assert.ok(none.asked.length <= 1);
  // A chain of five references: one a pass.
  const chain = { 'Справочник.Товары': Array.from({ length: 6 }, (_, i) => ({ Ссылка: ref(GOODS, i), Вид: ref(GOODS, i + 1), Вес: i })) };
  const deep = query('ВЫБРАТЬ Т.Вид.Вид.Вид.Вид.Вес КАК Вес ИЗ Справочник.Товары КАК Т ГДЕ Т.Ссылка = &П', 'З.УстановитьПараметр("П", Справочники.Товары.ПолучитьСсылку(Новый УникальныйИдентификатор("' + id(0) + '")));', 'Возврат З.Выполнить().Выгрузить()[0].Вес;');
  step = fill(deep, fakeBase(chain), { args: { Ссылка: ORDER }, passes: 2 });
  assert.equal(step.report.stopped, 'passes');
  assert.ok(step.report.not_read.length);
  step = fill(deep, fakeBase(chain), { args: { Ссылка: ORDER } });
  assert.equal(step.result.value.display, '4');
  const job = { fill: {}, base: { tables: {} }, run: (mocks, needs) => { needs.object(ref(GOODS, 1)); return { questions: [] }; } };
  const first = fillStep(job, { now: 0 });
  assert.equal(first.action, 'read');
  const late = fillStep(job, { state: { ...first.state, asked: [] }, answer: { tables: { 'Справочник.Виды': [{ Ссылка: 'a' }] }, read: [] }, now: 301_000 });
  assert.equal(late.report.stopped, 'time');
  const idle = fillStep(job, { state: first.state, answer: { tables: {}, read: [] }, now: 1000 });
  assert.equal(idle.report.stopped, 'no-progress');
});

test('tables given in run.mocks are not asked; what was read is not read again', () => {
  const code = query('ВЫБРАТЬ Т.Вес КАК Вес ИЗ Справочник.Товары КАК Т ГДЕ Т.Код = "3"', '', 'Возврат З.Выполнить().Выгрузить()[0].Вес;');
  const given = fakeBase(baseData());
  const own = fill(code, given, { args: { Ссылка: ORDER }, mocks: { tables: { 'Справочники.Товары': [{ Ссылка: ref(GOODS, 3), Код: '3', Вес: 77 }] } } });
  assert.equal(own.result.value.display, '77');
  assert.equal(given.asked.length, 0);
  const base = fakeBase(baseData()), once = fill(code, base, { args: { Ссылка: ORDER } });
  assert.equal(once.result.value.display, '3');
  const again = fakeBase(baseData()), kept = fill(code, again, { args: { Ссылка: ORDER }, mocks_base: JSON.parse(JSON.stringify(once.state.mocks)) });
  assert.equal(kept.result.value.display, '3');
  assert.equal(again.asked.length, 0);
});

test('balances: the movements when they are few, one record instead of them when many', () => {
  const code = query('ВЫБРАТЬ О.Товар КАК Товар, О.КоличествоОстаток КАК К ИЗ РегистрНакопления.Запасы.Остатки(&Дата, Товар В (ВЫБРАТЬ С.Товар ИЗ Документ.Заказ.Строки КАК С ГДЕ С.Ссылка = &Ссылка)) КАК О', 'З.УстановитьПараметр("Дата", \'20260125\');', 'Т = З.Выполнить().Выгрузить(); Возврат "" + Т.Количество() + "/" + Т[0].К;');
  const few = fill(code, fakeBase(baseData()), { args: { Ссылка: ORDER } });
  assert.equal(few.result.value.text, '2/30');
  const many = fill(code, fakeBase(baseData(), { rows: 2 }), { args: { Ссылка: ORDER } });
  assert.equal(many.result.value.text, '2/30');
  assert.match(many.report.truncated.map((t) => t.note).join(), /свёрнуты в остаток/);
});

test('a made-up opening balance goes when the movements are read, and a later one is corrected by an earlier', () => {
  const opening = { Период: '2025-01-01T00:00:00', Регистратор: 'Документы.Заказ.00000000-0000-0000-0000-000000000001', НомерСтроки: 1, Активность: true, ВидДвижения: 'ВидДвиженияНакопления.Приход', Товар: ref(GOODS, 1), Количество: 35 };
  const state = { mocks: { tables: { 'РегистрНакопления.Запасы': [{ ...opening }] } }, asked: [], pass: 0, passes: [], truncated: [], failed: [], limits: {} };
  fillTake(state, { tables: {}, closed: [{ table: 'РегистрНакопления.Запасы', dims: ['Товар'], rows: [{ Товар: ref(GOODS, 1) }] }], read: [] });
  assert.equal(state.mocks.tables['РегистрНакопления.Запасы'].length, 0);
  const balance = (date, q) => ({ balances: [{ table: 'РегистрНакопления.Запасы', dims: ['Товар'], resources: ['Количество'], at: { date }, rows: [{ Товар: ref(GOODS, 1), Количество: q }], recorder: opening.Регистратор }], read: [] });
  fillTake(state, balance('20260201000000', 40));
  fillTake(state, balance('20260101000000', 25));
  const list = state.mocks.tables['РегистрНакопления.Запасы'].map((r) => [r.Период, r.Количество]);
  assert.deepEqual(list.sort(), [['2025-12-31T23:59:59', 25], ['2026-01-31T23:59:59', 15]]);
});

test('constants and an object of a reference the code reads', () => {
  const base = fakeBase(baseData(), { constants: { Валюта: 'руб' } });
  const step = fill('Функция Проба(Ссылка)\nВозврат Константы.Валюта.Получить() + Ссылка.Склад + Ссылка.Строки.Количество();\nКонецФункции', base, { args: { Ссылка: 'e1cib/data/Документ.Заказ?ref=' + '8000000000000001' + '40000000' + '00000000' } });
  assert.equal(step.report.stopped, 'complete', JSON.stringify(step.report));
  assert.equal(step.result.value.text, 'рубОсновной2');
});

test('links, options and what is known already', () => {
  assert.equal(fillLinkRef('e1cib/data/Документ.Заказ?ref=89abcdef0123456747894567aabbccdd'), 'Документы.Заказ.aabbccdd-4567-4789-89ab-cdef01234567');
  assert.equal(fillLinkRef('https://x/y'), null);
  assert.throws(() => hostRun(null, { fill: { passes: 0 }, run: null }), /fill\.passes/);
  assert.throws(() => hostRun(null, { fill: { база: 'x' } }), /нет параметра/);
  assert.throws(() => hostRun(null, { fill: {}, cases: [{}] }), /cases/);
  const need = (v, op = 'in') => ({ kind: 'rows', table: 'Справочник.Товары', conds: [{ f: 'Код', op, v }] });
  const mocks = { $read: { rows: [{ table: 'справочники.товары', kind: 'rows', conds: need([['s', '1'], ['s', '2']]).conds }] } };
  assert.equal(fillKnown(mocks, need([['s', '2']])), true);
  assert.equal(fillKnown(mocks, need([['s', '3']])), false);
  assert.equal(fillKnown(mocks, { kind: 'rows', table: 'Справочник.Товары', conds: [] }), false);
});

test('a base that stops answering ends the loop with what was read; nothing is marked as read', () => {
  const base = fakeBase(baseData()), code = query('ВЫБРАТЬ С.Товар.Вид.Ставка КАК Ставка ИЗ Документ.Заказ.Строки КАК С ГДЕ С.Ссылка = &Ссылка');
  const real = base.answer;
  base.answer = (needs) => (base.asked.length ? { failed: 'соединение разорвано' } : real(needs));
  const step = fill(code, base, { args: { Ссылка: ORDER } });
  assert.equal(step.report.stopped, 'base');
  assert.match(step.report.reason, /соединение разорвано/);
  assert.equal(counts(step)['Документ.Заказ.Строки'], 2);
  base.answer = real;
  const again = fill(code, base, { args: { Ссылка: ORDER }, mocks_base: step.state.mocks });
  assert.equal(again.report.stopped, 'complete');
  assert.equal(counts(again)['Справочник.Виды'], 2, 'the next fill reads what this one did not');
});

test('«Добрать из базы» of the window: the same loop over the value at a line', { skip: !existsSync(new URL('../../web/qfc-fill.js', import.meta.url)) && 'the window of BSLEdit is not here' }, async () => {
  const base = fakeBase(baseData()), calls = [];
  let given = null, polls = 0;
  const window = createRequire(import.meta.url)('../../web/qfc-fill.js');
  window.connect((m) => {
    const body = JSON.parse(m.body); calls.push(body.action);
    if (body.action === 'start') given = body.needs ? base.answer(JSON.parse(body.needs)) : base.start();
    const done = body.action === 'wait' && ++polls % 2 === 0;
    setImmediate(() => window.onMessage({ request_id: m.request_id, status: 200, error: '', body: body.action === 'start' ? { id: 'x' } : done ? { done: true, result: given } : { done: false } }));
  });
  const { index, shift } = indexOf(query('ВЫБРАТЬ С.Товар.Вид.Ставка КАК Ставка ИЗ Документ.Заказ.Строки КАК С ГДЕ С.Ссылка = &Ссылка', '', 'Ставка = З.Выполнить().Выгрузить()[0].Ставка;\nВозврат Ставка;'));
  const answers = { conditions: {}, values: { 'Значение параметра на входе: Ссылка': { $qfcTyped: 'ref', value: ORDER } } };
  const at = { rel: LOOSE_REL, owner: '', line: 6 + (shift || 0), variable: 'Ставка', expression: '', mocks: answers };
  const step = async (job) => JSON.parse(JSON.stringify(evaluateFilled(index, { ...at, ...job })));
  const said = [];
  const r = await window.loop({ link: '', infobase: 'b', name: 'База' }, step, (text) => said.push(text), () => true);
  assert.equal(r.report.stopped, 'complete', JSON.stringify(r.report));
  assert.equal(r.mocks.tables['Справочник.Виды'].length, 2);
  const value = evaluateFilled(index, { ...at, mocks_base: r.mocks });
  assert.equal(value.found && value.display, '11', JSON.stringify([value.kind, value.display, value.values, value.conditions]));
  assert.match(window.said(r.report, 'База'), /^Данные базы «База»: добавлено 6 строк/);
  assert.ok(said.some((x) => /Проход 1/.test(x)) && calls.includes('wait'));
});

test('a table that does not fit is left out alone; an empty reference is not asked', () => {
  const data = baseData(40); for (const r of data['Справочник.Товары']) r.Описание = 'я'.repeat(360000);
  const base = fakeBase(data), step = fill(query('ВЫБРАТЬ Т.Ссылка КАК Ссылка, К.Ставка КАК Ставка ИЗ Справочник.Товары КАК Т ЛЕВОЕ СОЕДИНЕНИЕ Справочник.Виды КАК К ПО ИСТИНА ГДЕ К.Ссылка <> &Ссылка; ВЫБРАТЬ С.Номер ИЗ Документ.Заказ КАК С ГДЕ С.Ссылка = ЗНАЧЕНИЕ(Документ.Заказ.ПустаяСсылка)'), base, { args: { Ссылка: ORDER } });
  assert.equal(step.report.stopped, 'complete', JSON.stringify(step.report));
  assert.equal(counts(step)['Справочник.Виды'], 7);
  assert.ok(!counts(step)['Справочник.Товары']);
  assert.match(step.report.truncated.find((t) => t.table === 'Справочник.Товары').note, /не поместились/);
  assert.ok(!base.asked.flat().some((n) => n.table === 'Документ.Заказ'), JSON.stringify(base.asked.flat().map((n) => n.table)));
});

test('a reference the code made itself is not looked for in the base', () => {
  const base = fakeBase(baseData()), step = fill(`Функция Ф()
	Новый1 = Справочники.Товары.СоздатьЭлемент(); Новый1.Наименование = "Новый"; Новый1.Записать();
	З = Новый Запрос("ВЫБРАТЬ Т.Вес КАК Вес ИЗ Справочник.Товары КАК Т ГДЕ Т.Ссылка В (&С)");
	С = Новый Массив; С.Добавить(Новый1.Ссылка); З.УстановитьПараметр("С", С);
	Возврат З.Выполнить().Выгрузить().Количество() + Справочники.Виды.ПолучитьСсылку(Новый УникальныйИдентификатор()).Ставка;
КонецФункции`, base);
  const by = base.asked.flat().flatMap((n) => [n.ref, ...(n.conds || []).filter((c) => c.f === 'Ссылка').flatMap((c) => c.v.map((x) => x[1]))]).filter(Boolean);
  assert.deepEqual(by, [], JSON.stringify(step.report));
  assert.deepEqual(step.report.failed || [], []);
});

test('the mode of replacement of a set of records; a run cut by its limit is not called complete', () => {
  const base = fakeBase(baseData(2)), step = fill(`Функция Ф()
	Прочитать = Новый Запрос("ВЫБРАТЬ КОЛИЧЕСТВО(*) КАК К, СУММА(Ц.Цена) КАК С ИЗ РегистрСведений.Цены КАК Ц");
	Итог = ""; Строка = Прочитать.Выполнить().Выгрузить()[0]; Итог = Итог + Строка.К + "/" + Строка.С;
	Для Каждого Режим Из СтрРазделить("Слияние,Обновление,Удаление", ",") Цикл
		Набор = РегистрыСведений.Цены.СоздатьНаборЗаписей();
		З = Набор.Добавить(); З.Период = '20260105'; З.Товар = Справочники.Товары.ПолучитьСсылку(Новый УникальныйИдентификатор("${id(1)}")); З.Цена = 7;
		Если Режим = "Слияние" Тогда Набор.Записать(РежимЗамещения.Слияние); ИначеЕсли Режим = "Обновление" Тогда З.Цена = 8; Набор.Записать(РежимЗамещения.Обновление); Иначе Набор.Записать(РежимЗамещения.Удаление); КонецЕсли;
		Строка = Прочитать.Выполнить().Выгрузить()[0]; Итог = Итог + " " + Строка.К + "/" + Строка.С;
	КонецЦикла;
	Возврат Итог;
КонецФункции`, base);
  assert.equal(step.result.status, 'done', JSON.stringify(step.result));
  assert.equal(step.result.value.text, '6/390 6/292 6/293 5/285');
  const cut = fillStep({ run: () => ({ status: 'failed', error: 'превышено время выполнения', questions: [] }), base: { tables: {} }, fill: {} });
  assert.equal(cut.report.stopped, 'run');
});

test('of a table that does not fit the rows asked one by one are kept; КОНЕЦПЕРИОДА of one argument is that of the day', () => {
  const data = baseData(40); for (const r of data['Справочник.Товары']) r.Описание = 'я'.repeat(360000);
  const base = fakeBase(data), step = fill(`Функция Ф(Ссылка)
	З = Новый Запрос("ВЫБРАТЬ С.Товар.Вес КАК Вес ИЗ Документ.Заказ.Строки КАК С ГДЕ С.Ссылка = &Ссылка УПОРЯДОЧИТЬ ПО С.НомерСтроки; ВЫБРАТЬ КОЛИЧЕСТВО(*) КАК К ИЗ Справочник.Товары КАК Т; ВЫБРАТЬ КОНЕЦПЕРИОДА(ДАТАВРЕМЯ(2026, 5, 7, 10, 20, 30)) КАК К, НАЧАЛОПЕРИОДА(ДАТАВРЕМЯ(2026, 5, 7, 10, 20, 30)) КАК Н");
	З.УстановитьПараметр("Ссылка", Ссылка); Р = З.ВыполнитьПакет(); Т = Р[0].Выгрузить(); Д = Р[2].Выгрузить()[0];
	Возврат "" + Т[0].Вес + "/" + Т[1].Вес + " " + Формат(Д.К, "ДФ=ddHHmmss") + " " + Формат(Д.Н, "ДФ=ddHHmmss");
КонецФункции`, base, { args: { Ссылка: ORDER } });
  assert.equal(step.result.value.text, '1/2 07235959 07000000', JSON.stringify([step.result.error, step.result.questions, step.result.errors, step.report]));
  assert.equal(counts(step)['Справочник.Товары'], 2);
  assert.match(step.report.truncated.find((t) => t.table === 'Справочник.Товары').note, /не поместились в мок/);
});

test('the parents of a hierarchy are read one by one', () => {
  const data = baseData(5), group = (n, up) => ({ Ссылка: ref(GOODS, 900 + n), Наименование: 'Группа ' + n, ЭтоГруппа: true, Родитель: up ? ref(GOODS, 900 + up) : GOODS + '.ПустаяСсылка' });
  data['Справочник.Товары'].forEach((r) => { r.ЭтоГруппа = false; r.Родитель = ref(GOODS, 901); });
  data['Справочник.Товары'].push(group(1, 2), group(2, 0));
  const base = fakeBase(data), step = fill(query('ВЫБРАТЬ Т.Ссылка КАК Товар, Т.Вес КАК Вес ИЗ Справочник.Товары КАК Т ГДЕ НЕ Т.ЭтоГруппа И Т.Вес > 2 И &Ссылка = &Ссылка ИТОГИ СУММА(Вес) ПО Товар ИЕРАРХИЯ'), base, { args: { Ссылка: ORDER } });
  assert.deepEqual([step.report.stopped, step.report.left, step.result.status], ['complete', [], 'done'], JSON.stringify(step.report));
  assert.ok(base.asked.flat().some((n) => n.kind === 'object' && n.ref === ref(GOODS, 902)), JSON.stringify(base.asked));
});

test('the module of a set of records calls the methods of its rows by their names', () => {
  const base = fakeBase(baseData(2)), step = fill('Функция Ф()\n\tН = РегистрыСведений.Цены.СоздатьНаборЗаписей(); З = Н.Добавить(); З.Период = \'20260109\'; З.Цена = 100; Н.Записать(РежимЗамещения.Слияние); Возврат "" + Н[0].Цена;\nКонецФункции', base);
  assert.deepEqual([step.result.status, step.result.value.text, step.report.left], ['done', '109', []], JSON.stringify(step.report));
});

test('a broken reference of the base gives NULL in a query, not a question', () => {
  const data = baseData(5), up = ref(GOODS, 950);
  data['Справочник.Товары'].forEach((r) => { r.ЭтоГруппа = false; r.Родитель = up; });
  const base = fakeBase(data), step = fill(query('ВЫБРАТЬ Т.Ссылка КАК Товар, ЕСТЬNULL(Т.Родитель.Наименование, "нет") КАК Группа, Т.Вес КАК Вес ИЗ Справочник.Товары КАК Т ГДЕ НЕ Т.ЭтоГруппа И &Ссылка = &Ссылка ИТОГИ СУММА(Вес) ПО Товар ИЕРАРХИЯ', '', 'Т = З.Выполнить().Выгрузить(); Возврат Т[Т.Количество() - 1].Группа;'), base, { args: { Ссылка: ORDER } });
  assert.deepEqual([step.report.stopped, step.report.left, step.result.value.text], ['complete', [], 'нет'], JSON.stringify(step.report));
  assert.deepEqual(step.state.mocks.gone, [up]);
});

test('the objects a query lacks are asked all at once', () => {
  const data = baseData(40); data['Справочник.Товары'].forEach((r, i) => { r.Родитель = ref(GOODS, 900 + i); r.ЭтоГруппа = false; });
  for (let i = 0; i < 40; i++) data['Справочник.Товары'].push({ Ссылка: ref(GOODS, 900 + i), Наименование: 'Группа ' + i, ЭтоГруппа: true, Родитель: GOODS + '.ПустаяСсылка' });
  const base = fakeBase(data), step = fill(query('ВЫБРАТЬ Т.Ссылка КАК Товар, Т.Вес КАК Вес ИЗ Справочник.Товары КАК Т ГДЕ НЕ Т.ЭтоГруппа И &Ссылка = &Ссылка ИТОГИ СУММА(Вес) ПО Товар ИЕРАРХИЯ'), base, { args: { Ссылка: ORDER } });
  assert.deepEqual([step.report.stopped, step.report.left, step.result.status], ['complete', [], 'done'], JSON.stringify(step.report));
  assert.ok(step.report.passes.length <= 4, JSON.stringify(step.report.passes));
});

test('a manager of a catalog is no reference; assigned to an attribute of a reference it is an empty one', () => {
  const step = fill('Функция Ф()\n\tО = Справочники.Товары.СоздатьЭлемент(); Разное = О.Вид <> Справочники.Виды; О.Вид = Справочники.Виды;\n\tВозврат "" + Разное + (О.Вид = Справочники.Виды.ПустаяСсылка());\nКонецФункции', fakeBase(baseData(2)));
  assert.deepEqual([step.result.status, step.result.value && step.result.value.text, step.report.left], ['done', 'ДаДа', []], JSON.stringify(step.report));
});

test('a package that lacks data asks for it: its queries over tables of the manager raise nothing', () => {
  const code = 'Функция Ф()\n\tЗ = Новый Запрос; З.МенеджерВременныхТаблиц = Новый МенеджерВременныхТаблиц;\n\tЗ.Текст = "ВЫБРАТЬ 1 КАК А ПОМЕСТИТЬ ВтОдна"; З.Выполнить();\n'
    + '\tЗ.Текст = "ВЫБРАТЬ Т.Ссылка КАК С ПОМЕСТИТЬ ВтДва ИЗ Справочник.Товары КАК Т; ВЫБРАТЬ КОЛИЧЕСТВО(*) КАК К ИЗ ВтДва КАК Д, ВтОдна КАК О";\n\tР = З.ВыполнитьПакет(); В = Р[1].Выбрать(); В.Следующий(); Возврат В.К;\nКонецФункции';
  const first = fill(code.replace('Ф()', 'Ф(П)').replace('З = Новый Запрос;', 'З = Новый Запрос; З.УстановитьПараметр("П", П);').replace('Товары КАК Т', 'Товары КАК Т ГДЕ Т.Код <> &П'), fakeBase(baseData(3))).result;
  assert.deepEqual([first.status, (first.errors || []).map((e) => e.message)], ['needs-answers', []], JSON.stringify(first));
  assert.ok(!(first.questions || []).some((q) => /ВтОдна|ВтДва/.test(JSON.stringify(q))), JSON.stringify(first.questions));
  const step = fill(code, fakeBase(baseData(3)));
  assert.deepEqual([step.result.status, step.result.value.display], ['done', '3']);
});

test('rows of a read cut short take a tenth of the mocks at most', () => {
  const need = { kind: 'rows', table: 'Справочник.Товары', conds: [] }, one = { kind: 'object', ref: ref(GOODS, 299) };
  const rows = Array.from({ length: 300 }, (_, i) => ({ Ссылка: ref(GOODS, i), Описание: 'я'.repeat(10000) }));
  const state = { pass: 0, passes: [], started: 0, truncated: [], failed: [], mocks: { tables: {}, $read: {} }, asked: [need, one] };
  fillTake(state, { tables: { 'Справочник.Товары': rows }, keys: { 'Справочник.Товары': ['Ссылка'] }, read: [{ rows: 300, truncated: true }, { rows: 1 }] });
  const kept = state.mocks.tables['Справочник.Товары'];
  assert.ok(kept.length > 100 && kept.length < 130 && kept.some((r) => r.Ссылка === ref(GOODS, 299)), String(kept.length));
  assert.match(JSON.stringify(state.truncated), /в мок взято строк: \d+ из 300/);
});

test('a source chosen by a condition is read before the one joined to it, whatever their order', () => {
  const base = fakeBase(baseData(500)), step = fill('Функция Ф()\n\tЗ = Новый Запрос("ВЫБРАТЬ СУММА(Ц.Цена) КАК С ИЗ РегистрСведений.Цены КАК Ц ВНУТРЕННЕЕ СОЕДИНЕНИЕ Справочник.Товары КАК Т ПО Ц.Товар = Т.Ссылка ГДЕ Т.Код = ""7""");\n\tВ = З.Выполнить().Выбрать(); В.Следующий(); Возврат В.С;\nКонецФункции', base);
  assert.deepEqual([step.result.status, step.result.value.display], ['done', '2 145'.replace(' ', step.result.value.display.replace(/\d/g, ''))]);
  assert.deepEqual([counts(step)['РегистрСведений.Цены'], counts(step)['Справочник.Товары']], [3, 1], JSON.stringify(step.report));
});

test('a condition by an attribute of an object not read yet waits for the object', () => {
  const base = fakeBase(baseData(500)), step = fill('Функция Ф(Товар)\n\tЗ = Новый Запрос("ВЫБРАТЬ &Т КАК Товар ПОМЕСТИТЬ Вт; ВЫБРАТЬ К.Ставка КАК Ставка ИЗ Вт КАК Стр ЛЕВОЕ СОЕДИНЕНИЕ Справочник.Виды КАК К ПО К.Ссылка = (Стр.Товар).Вид");\n\tЗ.УстановитьПараметр("Т", Товар); Р = З.ВыполнитьПакет(); В = Р[1].Выбрать(); В.Следующий(); Возврат В.Ставка;\nКонецФункции', base, { args: { Товар: ref(GOODS, 9) } });
  assert.deepEqual([step.result.status, step.result.value.display, counts(step)], ['done', '12', { 'Справочник.Товары': 1, 'Справочник.Виды': 1 }], JSON.stringify([step.result.error, step.report]));
});

test('what the rows of a table have alike is written once and read back the same', () => {
  const rows = [1, 2, 3, 4, 5].map((n) => ({ Ссылка: ref(GOODS, n), Пусто: '', Склад: n === 5 ? 'Другой' : 'Основной', Список: [] })); delete rows[2].Пусто;
  const set = { tables: { 'Справочник.Товары': rows }, emptyTables: true }, packed = packMocks(set);
  assert.deepEqual(packed.common, { 'Справочник.Товары': { Склад: 'Основной', Список: [] } });
  assert.deepEqual(Object.keys(packed.tables['Справочник.Товары'][4]), ['Ссылка', 'Пусто', 'Склад']);
  const back = unpackMocks(JSON.parse(JSON.stringify(packed)));
  assert.deepEqual(back.tables['Справочник.Товары'].map((r) => [r.Ссылка, r.Пусто, r.Склад, r.Список]), rows.map((r) => [r.Ссылка, r.Пусто, r.Склад, r.Список]));
  assert.equal(JSON.stringify(packMocks(packed)), JSON.stringify(packMocks(back)));
});

test('ВЫБРАТЬ ПЕРВЫЕ of one table asks for that many rows; an outer join turned down by ГДЕ is an inner one', () => {
  const top = fill('Функция Ф()\n\tЗ = Новый Запрос("ВЫБРАТЬ ПЕРВЫЕ 1 Ц.Период КАК Период, Ц.Цена КАК Цена ИЗ РегистрСведений.Цены КАК Ц УПОРЯДОЧИТЬ ПО Цена УБЫВ");\n\tВ = З.Выполнить().Выбрать(); В.Следующий(); Возврат В.Цена;\nКонецФункции', fakeBase(baseData(500)));
  assert.deepEqual([top.result.status, top.result.value.display.replace(/\D/g, ''), counts(top)], ['done', '49925', { 'РегистрСведений.Цены': 1 }], JSON.stringify(top.report));
  const join = fill('Функция Ф()\n\tЗ = Новый Запрос("ВЫБРАТЬ Ц.Цена КАК Цена ИЗ РегистрСведений.Цены КАК Ц ЛЕВОЕ СОЕДИНЕНИЕ Справочник.Товары КАК Т ПО Ц.Товар = Т.Ссылка ГДЕ Т.Код = ""7""");\n\tВозврат З.Выполнить().Выгрузить().Количество();\nКонецФункции', fakeBase(baseData(500)));
  assert.deepEqual([join.result.value.display, counts(join)['РегистрСведений.Цены']], ['3', 3], JSON.stringify(join.report));
});

test('a query over a temporary table not made yet asks nothing whole', () => {
  const base = fakeBase(baseData(500)), step = fill('Функция Ф(Товар)\n\tЗ = Новый Запрос("ВЫБРАТЬ Т.Вид.Ставка КАК Ставка, Т.Вид КАК Вид ПОМЕСТИТЬ Вт ИЗ Справочник.Товары КАК Т ГДЕ Т.Ссылка = &Т; ВЫБРАТЬ К.Наименование КАК Имя ИЗ Вт КАК Стр ЛЕВОЕ СОЕДИНЕНИЕ Справочник.Виды КАК К ПО Стр.Вид = К.Ссылка");\n\tЗ.УстановитьПараметр("Т", Товар); Р = З.ВыполнитьПакет(); В = Р[1].Выбрать(); В.Следующий(); Возврат В.Имя;\nКонецФункции', base, { args: { Товар: ref(GOODS, 9) } });
  assert.deepEqual([step.result.status, step.result.value.text, counts(step)], ['done', 'Вид 2', { 'Справочник.Товары': 1, 'Справочник.Виды': 1 }], JSON.stringify(step.report));
  assert.ok(base.asked.flat().every((n) => n.kind === 'object' || n.conds.length), JSON.stringify(base.asked));
});

test('rows joined to an empty reference through another table are not asked by the rest of the condition', () => {
  const base = fakeBase(baseData(500)), step = fill('Функция Ф()\n\tЗ = Новый Запрос("ВЫБРАТЬ ЗНАЧЕНИЕ(Справочник.Виды.ПустаяСсылка) КАК Вид, ""7"" КАК Код ПОМЕСТИТЬ Вт; ВЫБРАТЬ Т.Ссылка КАК Ссылка ИЗ Вт КАК Стр ЛЕВОЕ СОЕДИНЕНИЕ Справочник.Виды КАК К ПО К.Ссылка = Стр.Вид ЛЕВОЕ СОЕДИНЕНИЕ Справочник.Товары КАК Т ПО Т.Вид = К.Ссылка И Т.Код = Стр.Код");\n\tВозврат З.ВыполнитьПакет()[1].Выгрузить().Количество();\nКонецФункции', base);
  assert.deepEqual([step.result.status, step.result.value.display, counts(step)['Справочник.Товары'] || 0], ['done', '1', 0], JSON.stringify(step.report));
});

test('СхемаЗапроса: the fields of a temporary table made by the package; МоментВремени() of the object by its bare name', () => {
  const schema = fill('Функция Ф()\n\tС = Новый СхемаЗапроса; С.УстановитьТекстЗапроса("ВЫБРАТЬ Т.Ссылка КАК Ссылка, 1 КАК Число ПОМЕСТИТЬ Вт ИЗ Справочник.Товары КАК Т");\n\tН = С.ПакетЗапросов.Добавить(Тип("ЗапросВыбораСхемыЗапроса")); Н.Операторы[0].Источники.Добавить("Вт"); Имена = "";\n\tДля Каждого П Из Н.Операторы[0].Источники[0].Источник.ДоступныеПоля Цикл Имена = Имена + П.Имя + ";"; КонецЦикла;\n\tВозврат Имена;\nКонецФункции', fakeBase(baseData(1)));
  assert.deepEqual([schema.result.status, schema.result.value.text], ['done', 'Ссылка;Число;']);
  const moment = fill('Функция Ф(Заказ)\n\tО = Заказ.ПолучитьОбъект(); Возврат Формат(О.Момент(), "ДФ=dd.MM.yyyy");\nКонецФункции', fakeBase(baseData(1)), { args: { Заказ: ORDER } });
  assert.deepEqual([moment.result.status, moment.result.value.text], ['done', '20.01.2026'], JSON.stringify(moment.result));
});

test('of many rows only the fields the query names are read; what is taken of them later is read then', () => {
  const only = 'ВЫБРАТЬ Т.Ссылка КАК Ссылка, Т.Вес КАК Вес ИЗ Справочник.Товары КАК Т УПОРЯДОЧИТЬ ПО Вес';
  const code = (tail) => query(only, '', 'Т = З.Выполнить().Выгрузить(); С = Т[3].Ссылка; ' + tail);
  const base = fakeBase(baseData()), step = fill(code('Возврат "" + Т.Количество() + "/" + Т[3].Вес;'), base, { args: { Ссылка: ORDER } });
  assert.deepEqual([step.report.stopped, step.result.status, step.result.value.text], ['complete', 'done', '500/3'], JSON.stringify(step.report));
  const rows = step.state.mocks.tables['Справочник.Товары'];
  assert.equal(rows.length, 500);
  assert.ok(rows.every((r) => !('Вид' in r) && 'Вес' in r && 'Код' in r), JSON.stringify(rows[0]));
  // An attribute and an object by a reference: that one row whole, the others as they were.
  for (const tail of ['Возврат С.Вид.Наименование;', 'О = С.ПолучитьОбъект(); Возврат О.Вид.Наименование;']) {
    const one = fill(code(tail), fakeBase(baseData()), { args: { Ссылка: ORDER } });
    assert.deepEqual([one.result.status, one.result.value.text], ['done', 'Вид 3'], JSON.stringify(one.report));
    assert.equal(one.state.mocks.tables['Справочник.Товары'].filter((r) => 'Вид' in r).length, 1);
  }
  // Another query takes one more field: of all the rows; «*» — every field.
  for (const [text, want] of [['ВЫБРАТЬ КОЛИЧЕСТВО(РАЗЛИЧНЫЕ Т.Вид) КАК К ИЗ Справочник.Товары КАК Т', '7'], ['ВЫБРАТЬ КОЛИЧЕСТВО(РАЗЛИЧНЫЕ А.Вид) КАК К ИЗ (ВЫБРАТЬ * ИЗ Справочник.Товары КАК Т) КАК А', '7'], ['ВЫБРАТЬ КОЛИЧЕСТВО(РАЗЛИЧНЫЕ Т.Вид.Ставка) КАК К ИЗ Справочник.Товары КАК Т', '7']]) {
    const two = fill(code(`З.Текст = "${text}"; Возврат "" + З.Выполнить().Выгрузить()[0].К;`), fakeBase(baseData()), { args: { Ссылка: ORDER } });
    assert.deepEqual([two.result.status, two.result.value.text], ['done', want], JSON.stringify(two.report));
  }
  // The mocks kept, other code and no base: a field not read is asked about, not taken as empty.
  const alone = (c) => { const at = indexOf(c); return hostRun(at.index, { rel: LOOSE_REL, owner: '', shift: at.shift, args: { Ссылка: ORDER }, mocks_base: step.state.mocks }); };
  assert.equal(alone(code('Возврат "" + Т[3].Вес;')).value.text, '3');
  for (const c of [code('Возврат "" + С.Вид;'), code('О = С.ПолучитьОбъект(); Возврат "" + О.Вид;'), query('ВЫБРАТЬ Т.Вид КАК Вид ИЗ Справочник.Товары КАК Т', '', 'Возврат "" + З.Выполнить().Выгрузить()[0].Вид;')])
    assert.ok((alone(c).questions || []).length, c);
});

test('a register read wide by its fields: the slice has its dimensions, the whole records are asked by who takes them', () => {
  const text = 'ВЫБРАТЬ СУММА(Ц.Цена) КАК К ИЗ РегистрСведений.Цены.СрезПоследних(&Дата, ) КАК Ц';
  const code = (tail) => query(text, 'З.УстановитьПараметр("Дата", \'20260120\');', tail);
  const a = fill(code('Возврат "" + Формат(З.Выполнить().Выгрузить()[0].К, "ЧГ=");'), fakeBase(baseData(100)), { args: { Ссылка: ORDER } });
  assert.deepEqual([a.result.status, a.result.value.text], ['done', String(Array.from({ length: 100 }, (_, i) => i * 100 + 15).reduce((x, y) => x + y, 0))]);
  const b = fill('Функция Проба(Ссылка)\n\tЗ = Новый Запрос("ВЫБРАТЬ З.Регистратор КАК Р ИЗ РегистрНакопления.Запасы КАК З"); К = З.Выполнить().Выгрузить().Количество();\n\tЗ.Текст = "ВЫБРАТЬ СУММА(З.Количество) КАК К ИЗ РегистрНакопления.Запасы КАК З"; Возврат "" + К + "/" + Формат(З.Выполнить().Выгрузить()[0].К, "ЧГ=");\nКонецФункции', fakeBase(baseData(100)), { args: { Ссылка: ORDER } });
  assert.deepEqual([b.result.status, b.result.value.text], ['done', '300/7500'], JSON.stringify(b.report));
});

test('a row exists in another table: the base looks itself; a list and a hierarchy of one field are one condition', () => {
  const seen = (text, params = '') => { const b = fakeBase(baseData()); fill(query(text, params), b, { args: { Ссылка: ORDER } }); return b.asked.flat(); };
  const has = seen('ВЫБРАТЬ ПЕРВЫЕ 1 ИСТИНА КАК Найдено ИЗ РегистрНакопления.Запасы КАК Т ГДЕ Т.Активность И ИСТИНА В (ВЫБРАТЬ ПЕРВЫЕ 1 ИСТИНА ИЗ Документ.Заказ КАК О ГДЕ Т.Регистратор = О.Ссылка И Т.Период = О.Дата)').find((n) => n.table === 'РегистрНакопления.Запасы');
  assert.deepEqual(has.conds.find((c) => c.op === 'has').v, [['t', 'Документ.Заказ'], ['p', 'Регистратор=Ссылка'], ['p', 'Период=Дата']]);
  assert.equal(has.top, 1);
  const tree = seen('ВЫБРАТЬ МАКСИМУМ(Т.Вес) КАК К ИЗ Справочник.Товары КАК Т ГДЕ НЕ Т.ЭтоГруппа И (Т.Ссылка В ИЕРАРХИИ (&С) ИЛИ Т.Ссылка = &С)', `З.УстановитьПараметр("С", Справочники.Товары.ПолучитьСсылку(Новый УникальныйИдентификатор("${id(3)}")));`).find((n) => n.table === 'Справочник.Товары' && n.conds.length);
  assert.equal(tree.conds.find((c) => c.f === 'Ссылка').op, 'hier');
});
