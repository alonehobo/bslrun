// A query run over the tables of a data set (mocks.tables) instead of a base (2026-10-10).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import './bsl-query-schema-node.mjs';
import { runQueryPackage, mockTables, QueryGap, QueryUnsupported } from './query-run.mjs';
import { canonRef, mockValue } from './mocks.mjs';
import { ConfigIndex } from './config-index.mjs';
import { runMethod } from './code-run.mjs';
import { openCode, run as run1C } from '../bslrun/api.mjs';

const TABLES = {
  'Документ.Заказ': [
    { Ссылка: 'Документ.Заказ.З1', Номер: 'А-1', Дата: '01.03.2024', Контрагент: 'Справочник.Контрагенты.Иванов', Сумма: 100, ПометкаУдаления: false },
    { Ссылка: 'Документ.Заказ.З2', Номер: 'А-2', Дата: '15.03.2024', Контрагент: 'Справочник.Контрагенты.Петров', Сумма: 250, ПометкаУдаления: false },
    { Ссылка: 'Документ.Заказ.З3', Номер: 'Б-3', Дата: '20.04.2024', Контрагент: 'Справочник.Контрагенты.Иванов', Сумма: 50, ПометкаУдаления: false },
    { Ссылка: 'Документ.Заказ.З4', Номер: 'А-4', Дата: '21.04.2024', Контрагент: 'Справочник.Контрагенты.Иванов', Сумма: 999, ПометкаУдаления: true },
  ],
  'Справочник.Контрагенты': [
    { Ссылка: 'Справочник.Контрагенты.Иванов', Наименование: 'Иванов ИП', Регион: 'Москва' },
    { Ссылка: 'Справочник.Контрагенты.Петров', Наименование: 'Петров ООО', Регион: 'Тула' },
  ],
};
const parse = (text) => globalThis.BslQueryBuilderCore.parseSdbl(text);
function run(text, params = {}, temp = new Map()) {
  const tables = mockTables(TABLES, (v) => mockValue(v));
  const p = new Map(Object.entries(params).map(([k, v]) => [k.toLowerCase(), v]));
  return runQueryPackage(parse(text), { temp, table: (k) => tables.get(k), param: (n) => p.get(n.toLowerCase()), attribute: () => undefined });
}
const show = (v) => (v.k === 'null' ? null : v.k === 'mdenum' ? v.text : v.v);
const rows = (t) => t.rows.map((r) => t.columns.map((c) => show(r.get(c.toLowerCase()))));

test('a selection with a filter, a parameter and an order', () => {
  const [t] = run('ВЫБРАТЬ З.Номер, З.Сумма ИЗ Документ.Заказ КАК З ГДЕ НЕ З.ПометкаУдаления И З.Дата >= &Начало УПОРЯДОЧИТЬ ПО З.Сумма УБЫВ', { Начало: mockValue('10.03.2024') });
  assert.deepEqual(t.columns, ['Номер', 'Сумма']);
  assert.deepEqual(rows(t), [['А-2', 250], ['Б-3', 50]]);
});

test('grouping with aggregates, a dereferenced attribute and ИМЕЮЩИЕ', () => {
  const [t] = run(`ВЫБРАТЬ З.Контрагент.Наименование КАК Клиент, СУММА(З.Сумма) КАК Сумма, КОЛИЧЕСТВО(*) КАК Заказов
    ИЗ Документ.Заказ КАК З ГДЕ НЕ З.ПометкаУдаления СГРУППИРОВАТЬ ПО З.Контрагент.Наименование ИМЕЮЩИЕ СУММА(З.Сумма) > 100 УПОРЯДОЧИТЬ ПО Клиент`);
  assert.deepEqual(rows(t), [['Иванов ИП', 150, 2], ['Петров ООО', 250, 1]]);
});

test('a left join fills NULL; ЕСТЬNULL, ВЫБОР and ПОДОБНО', () => {
  const [t] = run(`ВЫБРАТЬ К.Наименование, ЕСТЬNULL(З.Сумма, 0) КАК Сумма, ВЫБОР КОГДА З.Номер ПОДОБНО "А%" ТОГДА "А" ИНАЧЕ "?" КОНЕЦ КАК Серия
    ИЗ Справочник.Контрагенты КАК К ЛЕВОЕ СОЕДИНЕНИЕ Документ.Заказ КАК З ПО З.Контрагент = К.Ссылка И З.Сумма > 200
    УПОРЯДОЧИТЬ ПО К.Наименование`);
  assert.deepEqual(rows(t), [['Иванов ИП', 999, 'А'], ['Петров ООО', 250, 'А']]);
  const [none] = run(`ВЫБРАТЬ К.Наименование, З.Номер ИЗ Справочник.Контрагенты КАК К ЛЕВОЕ СОЕДИНЕНИЕ Документ.Заказ КАК З ПО З.Контрагент = К.Ссылка И З.Сумма > 500 ГДЕ З.Номер ЕСТЬ NULL`);
  assert.deepEqual(rows(none), [['Петров ООО', null]]);
});

test('a temporary table, a package, ОБЪЕДИНИТЬ and В over a nested query', () => {
  const temp = new Map();
  const res = run(`ВЫБРАТЬ З.Ссылка, З.Сумма ПОМЕСТИТЬ ВТ ИЗ Документ.Заказ КАК З ГДЕ З.Сумма В (&Суммы);
    ВЫБРАТЬ "итого" КАК Вид, СУММА(В.Сумма) КАК Сумма ИЗ ВТ КАК В
    ОБЪЕДИНИТЬ ВСЕ ВЫБРАТЬ "макс", МАКСИМУМ(Т.Сумма) ИЗ Документ.Заказ КАК Т ГДЕ Т.Ссылка В (ВЫБРАТЬ ВТ.Ссылка ИЗ ВТ КАК ВТ)
    УПОРЯДОЧИТЬ ПО Сумма`, { Суммы: mockValue([100, 50]) }, temp);
  assert.deepEqual(rows(res[0]), [[2]]);
  assert.deepEqual(rows(res[1]), [['макс', 100], ['итого', 150]]);
  assert.ok(temp.has('вт'));
});

test('functions of dates and strings; aggregates over no rows', () => {
  const [t] = run(`ВЫБРАТЬ НАЧАЛОПЕРИОДА(З.Дата, МЕСЯЦ) КАК Месяц, СУММА(З.Сумма) КАК С, ПОДСТРОКА(МАКСИМУМ(З.Номер), 1, 1) КАК Буква
    ИЗ Документ.Заказ КАК З ГДЕ НЕ З.ПометкаУдаления СГРУППИРОВАТЬ ПО НАЧАЛОПЕРИОДА(З.Дата, МЕСЯЦ) УПОРЯДОЧИТЬ ПО Месяц`);
  assert.deepEqual(rows(t), [['20240301000000', 350, 'А'], ['20240401000000', 50, 'Б']]);
  const [empty] = run('ВЫБРАТЬ СУММА(З.Сумма) КАК С, КОЛИЧЕСТВО(З.Ссылка) КАК Н ИЗ Документ.Заказ КАК З ГДЕ З.Сумма > 10000');
  assert.deepEqual(rows(empty), [[null, 0]]);
});

test('what the data set lacks is asked; what is not evaluated is said', () => {
  assert.throws(() => run('ВЫБРАТЬ Т.Х ИЗ Справочник.Номенклатура КАК Т'), (e) => e instanceof QueryGap && e.kind === 'table' && e.name === 'Справочник.Номенклатура');
  assert.throws(() => run('ВЫБРАТЬ З.Склад ИЗ Документ.Заказ КАК З'), (e) => e instanceof QueryGap && e.kind === 'field');
  assert.throws(() => run('ВЫБРАТЬ З.Номер ИЗ Документ.Заказ КАК З ГДЕ З.Дата > &Нет'), (e) => e instanceof QueryGap && e.kind === 'param');
  assert.throws(() => run('ВЫБРАТЬ З.Номер КАК Номер ИЗ Документ.Заказ КАК З УПОРЯДОЧИТЬ ПО Номер, З.Контрагент ИЕРАРХИЯ'), QueryUnsupported);
  assert.throws(() => run('ВЫБРАТЬ З.Контрагент КАК К ИЗ Документ.Заказ КАК З ИТОГИ ПО К ИЕРАРХИЯ'), (e) => e instanceof QueryGap && e.kind === 'field' && /Родитель$/.test(e.name));
});

const MODULE = [
  'Функция ПродажиКлиента(Клиент, Начало) Экспорт',
  '\tЗапрос = Новый Запрос;',
  '\tЗапрос.Текст = "ВЫБРАТЬ З.Номер КАК Номер, З.Сумма КАК Сумма',
  '\t|ИЗ Документ.Заказ КАК З',
  '\t|ГДЕ З.Контрагент = &Клиент И З.Дата >= &Начало И НЕ З.ПометкаУдаления',
  '\t|УПОРЯДОЧИТЬ ПО З.Дата";',
  '\tЗапрос.УстановитьПараметр("Клиент", Клиент);',
  '\tЗапрос.УстановитьПараметр("Начало", Начало);',
  '\tВыборка = Запрос.Выполнить().Выбрать();',
  '\tИтог = 0; Номера = Новый Массив;',
  '\tПока Выборка.Следующий() Цикл',
  '\t\tИтог = Итог + Выборка.Сумма;',
  '\t\tНомера.Добавить(Выборка.Номер);',
  '\tКонецЦикла;',
  '\tТаблица = Запрос.Выполнить().Выгрузить();',
  '\tСообщить("Строк: " + Таблица.Количество() + ", итог " + Таблица.Итог("Сумма"));',
  '\tВозврат СтрСоединить(Номера, ",") + "=" + Итог;',
  'КонецФункции'].join('\n');
const REL = 'CommonModules/Продажи/Ext/Module.bsl';
const FILES = { 'Configuration.xml': '<Configuration><ChildObjects><Document>Заказ</Document><CommonModule>Продажи</CommonModule></ChildObjects></Configuration>', [REL]: MODULE };
const index = () => new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : FILES[rel] ?? null), commonModules: () => ['Продажи'] });

test('check_code run: the code\'s query runs over mocks.tables, its selection and its table are read', () => {
  const r = runMethod(index(), { rel: REL, method: 'ПродажиКлиента', args: { Клиент: 'Справочник.Контрагенты.Иванов', Начало: '01.01.2024' }, mocks: { tables: TABLES } });
  assert.equal(r.status, 'done', JSON.stringify(r));
  assert.equal(r.value.text, 'А-1,Б-3=150');
  assert.deepEqual(r.effects.map((e) => e.text), ['Строк: 2, итог 150']);
});

test('check_code run: a table the query needs and the data set lacks is a question', () => {
  const r = runMethod(index(), { rel: REL, method: 'ПродажиКлиента', args: { Клиент: 'Справочник.Контрагенты.Иванов', Начало: '01.01.2024' }, mocks: { tables: { 'Справочник.Контрагенты': TABLES['Справочник.Контрагенты'] } } });
  assert.equal(r.status, 'needs-answers');
  assert.ok(r.questions.some((q) => q.kind === 'query-table' && q.name === 'Документ.Заказ' && q.answer_in === 'mocks.tables'), JSON.stringify(r.questions));
});

test('check_code run without tables: the query reads tables made up with the simplest values', () => {
  const r = runMethod(index(), { rel: REL, method: 'ПродажиКлиента', args: { Клиент: 'Справочник.Контрагенты.Иванов', Начало: '01.01.2024' } });
  assert.equal(r.status, 'done', JSON.stringify(r));
  // The filter's values are the parameters': the one row is found; a number is the row's, a string «Поле 1».
  assert.equal(r.value.text, 'Номер 1=1');
  assert.deepEqual(r.generated_tables['Документ.Заказ'], [{ Ссылка: 'Документ.Заказ.Ген1', Контрагент: 'Справочник.Контрагенты.Иванов', Дата: '01.01.2024', ПометкаУдаления: false, Номер: 'Номер 1', Сумма: 1 }]);
  const asked = runMethod(index(), { rel: REL, method: 'ПродажиКлиента', generate: false, args: { Клиент: 'Справочник.Контрагенты.Иванов', Начало: '01.01.2024' } });
  assert.equal(asked.status, 'needs-answers');
  assert.equal(asked.generated_tables, undefined);
});

test('made-up tables follow the metadata, today\'s date and the references between them', () => {
  const files = { ...FILES,
    'Configuration.xml': '<Configuration><ChildObjects><Document>Заказ</Document><Catalog>Контрагенты</Catalog><CommonModule>Продажи</CommonModule></ChildObjects></Configuration>',
    'Documents/Заказ.xml': '<MetaDataObject><Document><Properties><Name>Заказ</Name></Properties><ChildObjects>'
      + '<Attribute uuid="1"><Properties><Name>Контрагент</Name><Type><v8:Type>cfg:CatalogRef.Контрагенты</v8:Type></Type></Properties></Attribute>'
      + '<Attribute uuid="2"><Properties><Name>Сумма</Name><Type><v8:Type>xs:decimal</v8:Type></Type></Properties></Attribute></ChildObjects></Document></MetaDataObject>',
    [REL]: ['Функция Отчёт() Экспорт',
      '\tЗапрос = Новый Запрос("ВЫБРАТЬ З.Контрагент.Наименование КАК Клиент, З.Дата КАК Дата, СУММА(З.Сумма) КАК Сумма ИЗ Документ.Заказ КАК З СГРУППИРОВАТЬ ПО З.Контрагент.Наименование, З.Дата");',
      '\tТ = Запрос.Выполнить().Выгрузить();',
      '\tВозврат Т[0].Клиент + "|" + Формат(Т[0].Дата, "ДФ=dd.MM.yyyy") + "|" + Т[0].Сумма + "|" + Т.Количество();',
      'КонецФункции'].join('\n') };
  const ix = new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : files[rel] ?? null), commonModules: () => ['Продажи'] });
  const r = runMethod(ix, { rel: REL, method: 'Отчёт' });
  const d = new Date();
  const today = String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + d.getFullYear();
  assert.equal(r.status, 'done', JSON.stringify(r));
  assert.equal(r.value.text, 'Наименование 1|' + today + '|1|1');
  assert.equal(r.generated_tables['Справочник.Контрагенты'][0].Ссылка, 'Справочник.Контрагенты.Ген1');
  assert.equal(r.generated_tables['Документ.Заказ'][0].Контрагент, 'Справочник.Контрагенты.Ген1');
  // Two rows asked: numbers 1 and 2, references Ген1 and Ген2.
  const two = runMethod(ix, { rel: REL, method: 'Отчёт', rows: 2 });
  assert.match(two.value.text, /\|2$/);
});

// 2026-11-28: a virtual table of a register comes grouped by the dimensions the query reads, as the platform builds it;
// a row whose resources are all zero is not there. Before, its rows stood per every dimension and an agent «collapsed» them after.
const MOVES = {
  'РегистрНакопления.ТоварыНаСкладах.ОстаткиИОбороты': [
    { Номенклатура: 'Справочник.Номенклатура.Гвозди', Склад: 'Справочник.Склады.Основной', КоличествоНачальныйОстаток: 1, КоличествоКонечныйОстаток: 5 },
    { Номенклатура: 'Справочник.Номенклатура.Гвозди', Склад: 'Справочник.Склады.Дальний', КоличествоНачальныйОстаток: 2, КоличествоКонечныйОстаток: 7 },
    { Номенклатура: 'Справочник.Номенклатура.Шурупы', Склад: 'Справочник.Склады.Основной', КоличествоНачальныйОстаток: 0, КоличествоКонечныйОстаток: 0 },
  ],
  'РегистрСведений.Цены.СрезПоследних': [
    { Номенклатура: 'Справочник.Номенклатура.Гвозди', ВидЦены: 'Справочник.ВидыЦен.Опт', Цена: 10 },
    { Номенклатура: 'Справочник.Номенклатура.Гвозди', ВидЦены: 'Справочник.ВидыЦен.Розница', Цена: 12 },
  ],
};
function runOver(given, text, params = {}) {
  const tables = mockTables(given, (v) => mockValue(v));
  const p = new Map(Object.entries(params).map(([k, v]) => [k.toLowerCase(), v]));
  return runQueryPackage(parse(text), { temp: new Map(), table: (k) => tables.get(k), param: (n) => p.get(n.toLowerCase()), attribute: () => undefined });
}
const NAILS = show(mockValue('Справочник.Номенклатура.Гвозди'));

test('a virtual table of balances and turnovers is grouped by the dimensions the query reads', () => {
  const vt = 'РегистрНакопления.ТоварыНаСкладах.ОстаткиИОбороты(&Начало, &Конец)';
  const [byItem] = runOver(MOVES, `ВЫБРАТЬ Т.Номенклатура, Т.КоличествоКонечныйОстаток ИЗ ${vt} КАК Т`);
  assert.deepEqual(rows(byItem), [[NAILS, 12]]);
  const [byStore] = runOver(MOVES, `ВЫБРАТЬ Т.Номенклатура, Т.Склад, Т.КоличествоКонечныйОстаток ИЗ ${vt} КАК Т`);
  assert.equal(byStore.rows.length, 2, 'Шурупы: every resource zero, the row is not in the table');
  // Without КАК, unqualified fields; an alias of the output in УПОРЯДОЧИТЬ ПО is not a dimension.
  const [bare] = runOver(MOVES, `ВЫБРАТЬ Номенклатура, КоличествоНачальныйОстаток КАК Было ИЗ ${vt} УПОРЯДОЧИТЬ ПО Было`);
  assert.deepEqual(rows(bare), [[NAILS, 3]]);
  const [total] = runOver(MOVES, `ВЫБРАТЬ Т.КоличествоКонечныйОстаток ИЗ ${vt} КАК Т`);
  assert.deepEqual(rows(total), [[12]]);
  const [all] = runOver(MOVES, `ВЫБРАТЬ * ИЗ ${vt} КАК Т`);
  assert.equal(all.rows.length, 2);
});

// 2026-11-28, the AT base: an accounting balance in Дт and Кт is the balance of the row the query reads, on the side
// of its sign (an active account's negative row stays in Дт); a row of zero balance is not there.
test('an accounting balance in Дт and Кт is collapsed to the fields the query reads', () => {
  const acc = (n) => 'ПланСчетов.Хозрасчетный.' + n;
  const given = { 'РегистрБухгалтерии.Хозрасчетный.Остатки': [
    { Счет: acc('Расчеты'), Субконто1: 'Справочник.Контрагенты.Альфа', СуммаОстатокДт: 100, СуммаОстатокКт: 0, СуммаРазвернутыйОстатокДт: 100, СуммаРазвернутыйОстатокКт: 0 },
    { Счет: acc('Расчеты'), Субконто1: 'Справочник.Контрагенты.Бета', СуммаОстатокДт: 0, СуммаОстатокКт: 30.1, СуммаРазвернутыйОстатокДт: 0, СуммаРазвернутыйОстатокКт: 30.1 },
    { Счет: acc('Расчеты'), Субконто1: 'Справочник.Контрагенты.Гамма', СуммаОстатокДт: 0.2, СуммаОстатокКт: 0, СуммаРазвернутыйОстатокДт: 0.2, СуммаРазвернутыйОстатокКт: 0 },
    { Счет: acc('Расчеты'), Субконто1: 'Справочник.Контрагенты.Гамма', СуммаОстатокДт: 0.1, СуммаОстатокКт: 0.3, СуммаРазвернутыйОстатокДт: 0.1, СуммаРазвернутыйОстатокКт: 0.3 },
    { Счет: acc('Продажи'), Субконто1: 'Справочник.Номенклатура.Гвозди', СуммаОстатокДт: 50, СуммаОстатокКт: 0, СуммаРазвернутыйОстатокДт: 50, СуммаРазвернутыйОстатокКт: 0 },
    { Счет: acc('Продажи'), Субконто1: 'Справочник.Номенклатура.Шурупы', СуммаОстатокДт: -80, СуммаОстатокКт: 0, СуммаРазвернутыйОстатокДт: -80, СуммаРазвернутыйОстатокКт: 0 },
  ] };
  const vt = 'РегистрБухгалтерии.Хозрасчетный.Остатки(&Дата)';
  const [byAccount] = runOver(given, `ВЫБРАТЬ Т.Счет, Т.СуммаОстатокДт, Т.СуммаОстатокКт, Т.СуммаРазвернутыйОстатокКт ИЗ ${vt} КАК Т УПОРЯДОЧИТЬ ПО Т.СуммаОстатокДт`);
  // Расчеты: 100.3 - 30.4 in Дт, the Кт side empty; Продажи: active, -30 stays in Дт.
  assert.deepEqual(rows(byAccount).map((r) => r.slice(1)), [[-30, 0, 0], [69.9, 0, 0]]);
  const [bySub] = runOver(given, `ВЫБРАТЬ Т.Субконто1, Т.СуммаОстатокДт, Т.СуммаОстатокКт ИЗ ${vt} КАК Т ГДЕ Т.Счет = &Счет`, { Счет: mockValue(acc('Расчеты')) });
  assert.equal(bySub.rows.length, 2, 'Гамма: 0.2 + 0.1 - 0.3 is zero, its row is not there');
  const [total] = runOver(given, `ВЫБРАТЬ Т.СуммаОстатокДт, Т.СуммаОстатокКт ИЗ ${vt} КАК Т`);
  assert.deepEqual(rows(total), [[39.9, 0]]);
});

test('a slice of the last stays per every dimension', () => {
  const [t] = runOver(MOVES, 'ВЫБРАТЬ Ц.Номенклатура, Ц.Цена ИЗ РегистрСведений.Цены.СрезПоследних(&Дата) КАК Ц');
  assert.equal(t.rows.length, 2);
});

test('check_code run: made-up rows of a virtual table come grouped by the dimensions the query reads', () => {
  const rel = 'CommonModules/Склад/Ext/Module.bsl';
  const files = { 'Configuration.xml': '<Configuration><ChildObjects><CommonModule>Склад</CommonModule></ChildObjects></Configuration>',
    [rel]: ['Функция Остаток(Товар) Экспорт',
      '\tЗапрос = Новый Запрос;',
      '\tЗапрос.Текст = "ВЫБРАТЬ Т.Номенклатура КАК Номенклатура, Т.КоличествоКонечныйОстаток КАК Остаток ИЗ РегистрНакопления.ТоварыНаСкладах.ОстаткиИОбороты(, , , , ) КАК Т ГДЕ Т.Номенклатура = &Товар";',
      '\tЗапрос.УстановитьПараметр("Товар", Товар);',
      '\tВыборка = Запрос.Выполнить().Выбрать();',
      '\tСтрок = 0; Итог = 0;',
      '\tПока Выборка.Следующий() Цикл',
      '\t\tСтрок = Строк + 1; Итог = Итог + Выборка.Остаток;',
      '\tКонецЦикла;',
      '\tВозврат "" + Строк + "|" + Итог;',
      'КонецФункции'].join('\n') };
  const ix = new ConfigIndex({ extensions: [], read: (owner, r) => (owner ? null : files[r] ?? null), commonModules: () => ['Склад'] });
  const r = runMethod(ix, { rel, method: 'Остаток', args: { Товар: 'Справочник.Номенклатура.Гвозди' }, rows: 3 });
  assert.equal(r.status, 'done', JSON.stringify(r));
  // Three made-up rows of one item (the filter's value) and three warehouses: one row, 1 + 2 + 3.
  assert.equal(r.value.text, '1|6');
});

// Answers of 1C 8.3.27: totals by hierarchy and by periods, В ИЕРАРХИИ, tuples; the virtual tables of registers.
const RECORDED = JSON.parse(fs.readFileSync(new URL('./query-run.1c.json', import.meta.url), 'utf8'));

test('hierarchy, periods and tuples answer as 1C does', () => {
  const nbsp = (t) => String(t).split('\u00a0').join(' ');
  for (const [name, c] of Object.entries(RECORDED.cases)) {
    const text = 'Функция Т() Экспорт\nРезультат = "";\nПопытка\n' + c.code
      + '\nИсключение\nРезультат = "ОШИБКА: " + КраткоеПредставлениеОшибки(ИнформацияОбОшибке());\nКонецПопытки;\nВозврат СтрЗаменить(СтрЗаменить(Строка(Результат), Символы.ПС, "¶"), Символы.ВК, "§");\nКонецФункции';
    const r = run1C(openCode(text), { method: 'Т', mocks: c.mocks === undefined ? undefined : RECORDED.mocks[c.mocks] });
    assert.equal(r.status, 'done', name + ' ' + r.error);
    assert.equal(nbsp(r.value.text), c.want, name);
  }
});

test('virtual tables are computed of the records of a register, their parameters obeyed', () => {
  const when = (s) => ({ k: 'date', v: s.replace(/\D/g, '').slice(0, 14) });
  const row = (r) => ({ ...r, Период: r.Период.replace(/^(\d+)-(\d+)-(\d+)T(.*)$/, '$3.$2.$1 $4') });
  const tables = mockTables(Object.fromEntries(Object.entries(RECORDED.registers).map(([k, list]) => [k, list.map(row)])), (v) => mockValue(v));
  const meta = () => [{ name: 'И1', dimension: true }, { name: 'И2', dimension: true }, { name: 'Р1', resource: true }, { name: 'Р2', resource: true }];
  const text = (v) => (!v || v.k === 'null' || v.k === 'undef' ? '' : v.k === 'mdenum' ? v.text : String(v.v));
  for (const [name, c] of Object.entries(RECORDED.virtual)) {
    const p = { д1: when(c.d1), д2: when(c.d2), с: { k: 'array', items: c.c.map((x) => mockValue(x)) }, и: mockValue(c.c[0]) };
    const [t] = runQueryPackage(parse(c.text), { temp: new Map(), table: (k) => tables.get(k), param: (x) => p[x.toLowerCase()], attribute: () => undefined, meta });
    assert.deepEqual(t.rows.map((r) => t.columns.map((x) => text(r.get(x.toLowerCase())) + '|').join('')).sort(), [...c.rows].sort(), name);
  }
});

test('a division by zero in a query is its error', () => {
  assert.throws(() => run('ВЫБРАТЬ 1 / 0 КАК А'), /Деление на 0/);
});

// Rules checked against 1C over the report queries of UNF, UT 11, BP 2, ZUP, Retail and ERP (2026-12-30).
const REG = { meta: () => [{ name: 'Касса', dimension: true }, { name: 'Вид', dimension: true }, { name: 'Сумма', resource: true }, { name: 'Вал', resource: true }],
  rows: [['01.01.2024', 'Д1', 1, 'А', 'х', '+', 100, 0], ['05.03.2024', 'Д2', 1, 'А', 'х', '+', 10, 0], ['05.03.2024', 'Д2', 2, 'А', 'у', '-', 30, 0], ['07.05.2024', 'Д3', 1, 'А', 'х', '-', 80, 0], ['08.03.2024', 'Д4', 1, 'Б', 'х', '+', 5, 0], ['09.03.2024', 'Д5', 1, 'Б', 'х', '-', 5, 0], ['10.03.2024', 'Д6', 1, 'А', 'х', '+', 0, 7]] };
function reg(text) {
  const tables = mockTables({ 'РегистрНакопления.ДС': REG.rows.map(([Период, r, НомерСтроки, Касса, Вид, s, Сумма, Вал]) => ({ Период, Регистратор: 'Документ.Ордер.' + r, НомерСтроки, Касса, Вид, ВидДвижения: s === '+' ? 'ВидДвиженияНакопления.Приход' : 'ВидДвиженияНакопления.Расход', Сумма, Вал })) }, (v) => mockValue(v));
  const [t] = runQueryPackage(parse(text), { temp: new Map(), table: (k) => tables.get(k), param: () => undefined, attribute: () => undefined, meta: REG.meta });
  return rows(t).map((r) => r.map((x) => (typeof x === 'string' && /^\d{14}$/.test(x) ? x.slice(4, 8) : typeof x === 'string' ? x.split('.').pop() : x)));
}
const VT = (period, fields, more = '') => `ВЫБРАТЬ ${fields} ИЗ РегистрНакопления.ДС.ОстаткиИОбороты(ДАТАВРЕМЯ(2024,2,10), ДАТАВРЕМЯ(2024,5,20), ${period}, ${more}, ) КАК Т`;

test('ОстаткиИОбороты by periods: the balance runs, both ends of the interval have a row', () => {
  const all = 'Т.Период, Т.СуммаНачальныйОстаток, Т.СуммаПриход, Т.СуммаРасход, Т.СуммаКонечныйОстаток';
  assert.deepEqual(reg(VT('Месяц', all)), [['0210', 100, 0, 0, 100], ['0301', 100, 15, 35, 80], ['0501', 80, 0, 80, 0]]);
  assert.deepEqual(reg(VT('Месяц', all, 'Движения')), [['0301', 100, 15, 35, 80], ['0501', 80, 0, 80, 0]]);
  // Д6 moves only Вал, which is not read: no row of it.
  assert.deepEqual(reg(VT('Регистратор', 'Т.Регистратор, Т.СуммаНачальныйОстаток, Т.СуммаКонечныйОстаток')), [[undefined, 100, 100], ['Д2', 100, 80], ['Д4', 80, 85], ['Д5', 85, 80], ['Д3', 80, 0]]);
});

test('the periodicity АВТО follows the fields read; without them it is one row of the interval', () => {
  assert.deepEqual(reg(VT('Авто', 'Т.ПериодМесяц, Т.Касса, Т.СуммаКонечныйОстаток')).sort(), [['0210', 'А', 100], ['0301', 'А', 80], ['0301', 'Б', 0], ['0501', 'А', 0]].sort());
  assert.deepEqual(reg(VT('Авто', 'Т.Касса, Т.СуммаПриход, Т.СуммаРасход')), [['А', 10, 110], ['Б', 5, 5]]);
});

test('every form read decides for every resource read whether a row is there', () => {
  // ВалКонечныйОстаток beside СуммаПриход: the row of Б stays for its movements, though both columns of balances are zero.
  assert.deepEqual(reg(VT('', 'Т.Касса, Т.СуммаКонечныйОстаток')), []);
  assert.deepEqual(reg(VT('', 'Т.Касса, Т.ВалПриход, Т.СуммаКонечныйОстаток')), [['А', 7, 0], ['Б', 0, 0]]);
});

test('functions and comparisons give what 1C gives', () => {
  const one = (e) => rows(run('ВЫБРАТЬ ' + e + ' КАК Р')[0])[0][0];
  const cond = (e) => one(`ВЫБОР КОГДА ${e} ТОГДА "да" КОГДА НЕ (${e}) ТОГДА "нет" ИНАЧЕ "null" КОНЕЦ`);
  for (const [e, v] of [['ОКР(-2.5)', -3], ['ОКР(1.005, 2)', 1.01], ['ВЫРАЗИТЬ(-2.5 КАК ЧИСЛО(10, 0))', -3], ['0.1 + 0.2', 0.3], ['ПОДСТРОКА("абвгд", 0, 2)', 'аб'], ['СТРНАЙТИ("абв", "Б")', 2], ['СТРЗАМЕНИТЬ("абаб", "А", "в")', 'вбвб'],
    ['ЛЕВ("абв", 2)', 'аб'], ['ПРАВ("абв", 2)', 'бв'], ['ДЕНЬ(ДАТАВРЕМЯ(2024,1,31))', 31], ['НЕДЕЛЯ(ДАТАВРЕМЯ(2024,12,31))', 53], ['НЕДЕЛЯ(ДАТАВРЕМЯ(2023,1,1))', 1], ['POW(2, 0.5)', 1.4142135623731],
    ['ПРЕДСТАВЛЕНИЕ(ДАТАВРЕМЯ(2024,1,5))', '05.01.2024 0:00:00'], ['ПРЕДСТАВЛЕНИЕ(1234567.5)', '1\u00a0234\u00a0567,5'], ['ПРЕДСТАВЛЕНИЕ(NULL)', null]]) assert.equal(one(e), v, e);
  for (const [e, v] of [['2 В (1, NULL)', 'null'], ['НЕ 2 В (1, NULL)', 'null'], ['3 МЕЖДУ NULL И 2', 'нет'], ['НЕОПРЕДЕЛЕНО = НЕОПРЕДЕЛЕНО', 'да'], ['ТИПЗНАЧЕНИЯ(1) = ТИП(ЧИСЛО)', 'да'], ['ТИПЗНАЧЕНИЯ(ЗНАЧЕНИЕ(Справочник.А.ПустаяСсылка)) = ТИП(Справочник.А)', 'да'], ['"Acqua" < "Авокадо"', 'да']]) assert.equal(cond(e), v, e);
  assert.throws(() => one('ДАТАВРЕМЯ(2024,1,1) + 1'), /Неверные параметры/);
});

test('nested joins, a nested query that reads the row outside, names without КАК', () => {
  const [t] = run(`ВЫБРАТЬ К.Наименование КАК К, З.Номер КАК Н, Д.Регион КАК Р ИЗ Справочник.Контрагенты КАК К
    ЛЕВОЕ СОЕДИНЕНИЕ Документ.Заказ КАК З ВНУТРЕННЕЕ СОЕДИНЕНИЕ Справочник.Контрагенты КАК Д ПО З.Контрагент = Д.Ссылка ПО К.Ссылка = Д.Ссылка И З.Сумма > 200
    УПОРЯДОЧИТЬ ПО К.Наименование`);
  assert.deepEqual(rows(t), [['Иванов ИП', 'А-4', 'Москва'], ['Петров ООО', 'А-2', 'Тула']]);
  assert.deepEqual(rows(run(`ВЫБРАТЬ К.Наименование ИЗ Справочник.Контрагенты КАК К ГДЕ "А-2" В (ВЫБРАТЬ З.Номер ИЗ Документ.Заказ КАК З ГДЕ З.Контрагент = К.Ссылка)`)[0]), [['Петров ООО']]);
  assert.deepEqual(run('ВЫБРАТЬ З.Контрагент.Регион, З.Номер ИЗ Документ.Заказ КАК З')[0].columns, ['КонтрагентРегион', 'Номер']);
  assert.deepEqual(rows(run('ВЫБРАТЬ Справочник.Контрагенты.Регион КАК Р ИЗ Справочник.Контрагенты УПОРЯДОЧИТЬ ПО Р')[0]), [['Москва'], ['Тула']]);
});

// ГРУППИРУЮЩИМ НАБОРАМ as 1C 8.5.4 gave it (a server base; a file base leaves out the row of the set () beside other sets).
test('grouping sets: a row for every set, NULL where the set lacks the expression, inside an aggregate too', () => {
  const T = 'ВЫБРАТЬ 1 КАК А, 1 КАК Б, 10 КАК С ПОМЕСТИТЬ Т ОБЪЕДИНИТЬ ВСЕ ВЫБРАТЬ 1, 2, 20 ОБЪЕДИНИТЬ ВСЕ ВЫБРАТЬ 2, 1, 30; ';
  const sets = (q) => rows(run(T + q)[1]);
  assert.deepEqual(sets('ВЫБРАТЬ Т.А, Т.Б, СУММА(Т.С) КАК С, СГРУППИРОВАНОПО(Т.А) КАК ГА ИЗ Т КАК Т СГРУППИРОВАТЬ ПО ГРУППИРУЮЩИМ НАБОРАМ ((Т.А, Т.Б), (Т.Б), (Т.Б), ())'),
    [[1, 1, 10, true], [1, 2, 20, true], [2, 1, 30, true], [null, 1, 40, false], [null, 2, 20, false], [null, 1, 40, false], [null, 2, 20, false], [null, null, 60, false]]);
  assert.deepEqual(sets('ВЫБРАТЬ Т.А, СУММА(Т.С) КАК С ИЗ Т КАК Т СГРУППИРОВАТЬ ПО ГРУППИРУЮЩИМ НАБОРАМ (Т.А, (Т.С))'), [[1, null], [2, null], [null, 10], [null, 20], [null, 30]]);
  assert.deepEqual(sets('ВЫБРАТЬ СУММА(Т.С) КАК С, Т.А + 1 КАК П, ВЫБОР КОГДА СГРУППИРОВАНОПО(Т.Б) ТОГДА 1 ИНАЧЕ 0 КОНЕЦ КАК К, Т.Б ИЗ Т КАК Т СГРУППИРОВАТЬ ПО ГРУППИРУЮЩИМ НАБОРАМ ((Т.А), (Т.Б), (Т.А, Т.Б)) ИМЕЮЩИЕ СУММА(Т.С) > 15 И СГРУППИРОВАНОПО(Т.А) УПОРЯДОЧИТЬ ПО С, К'),
    [[20, 2, 1, 2], [30, 2, 0, null], [30, 3, 0, null], [30, 3, 1, 1]]);
});

test('bounds of virtual tables: МоментВремени and Граница', () => {
  const at = { k: 'date', v: '20240305000000' }, doc = { k: 'mdenum', text: 'Документ.Ордер.Д2' };
  const moment = { k: 'rec', moment: { date: at, ref: doc } }, edge = (value, shut) => ({ k: 'rec', edge: { value, shut } });
  const ask = (text, value) => {
    const tables = mockTables({ 'РегистрНакопления.ДС': REG.rows.map(([Период, r, НомерСтроки, Касса, Вид, s, Сумма, Вал]) => ({ Период, Регистратор: 'Документ.Ордер.' + r, НомерСтроки, Касса, Вид, ВидДвижения: s === '+' ? 'ВидДвиженияНакопления.Приход' : 'ВидДвиженияНакопления.Расход', Сумма, Вал })) }, (v) => mockValue(v));
    return rows(runQueryPackage(parse(text), { temp: new Map(), table: (k) => tables.get(k), param: () => value, attribute: () => undefined, meta: REG.meta })[0])[0][0];
  };
  const left = 'ВЫБРАТЬ СУММА(Т.СуммаОстаток) КАК С ИЗ РегистрНакопления.ДС.Остатки(&Г, Касса = "А") КАК Т';
  assert.deepEqual([at, moment, edge(at, false), edge(at, true), edge(moment, false), edge(moment, true)].map((x) => ask(left, x)), [100, 100, 80, 100, 80, 100]);
  const turn = 'ВЫБРАТЬ СУММА(Т.СуммаРасход) КАК С ИЗ РегистрНакопления.ДС.Обороты(&Г, , , Касса = "А") КАК Т';
  assert.deepEqual([at, moment, edge(at, true), edge(moment, true)].map((x) => ask(turn, x)), [110, 110, 80, 80]);
});

test('documents of one second and of different kinds: their order is asked, typeOrder answers', () => {
  const tables = mockTables({ 'РегистрНакопления.ДС': [['Документ.А.1', '+', 10], ['Документ.Б.1', '-', 10]].map(([Регистратор, s, Сумма]) => ({ Период: '31.01.2024', Регистратор, НомерСтроки: 1, Касса: 'К', ВидДвижения: s === '+' ? 'ВидДвиженияНакопления.Приход' : 'ВидДвиженияНакопления.Расход', Сумма })) }, (v) => mockValue(v));
  const ask = (text, typeOrder) => rows(runQueryPackage(parse(text), { temp: new Map(), table: (k) => tables.get(k), param: () => undefined, attribute: () => undefined, meta: REG.meta, typeOrder })[0]).map((r) => r.map((x) => (typeof x === 'string' ? x.split('.')[1] : x)));
  const text = 'ВЫБРАТЬ Т.Регистратор, Т.СуммаНачальныйОстаток, Т.СуммаКонечныйОстаток ИЗ РегистрНакопления.ДС.ОстаткиИОбороты(, , Регистратор) КАК Т';
  assert.throws(() => ask(text), (e) => e.kind === 'order' && e.name === 'Документ.А, Документ.Б');
  assert.deepEqual(ask(text, ['документы.б', 'документы.а']), [['Б', 0, -10], ['А', -10, 0]]);
  assert.throws(() => ask('ВЫБРАТЬ МАКСИМУМ(Т.Регистратор) КАК Р ИЗ РегистрНакопления.ДС КАК Т'), (e) => e.kind === 'order');
  // The turnovers alone do not depend on it.
  assert.equal(ask('ВЫБРАТЬ Т.Регистратор, Т.СуммаПриход, Т.СуммаРасход ИЗ РегистрНакопления.ДС.ОстаткиИОбороты(, , Регистратор) КАК Т').length, 2);
});

test('given rows of an accounting register: УточнениеПериода is a period, not a line; ОборотыДтКт without an account moves zero', () => {
  const given = (name, list, text) => {
    const tables = mockTables({ [name]: list }, (v) => mockValue(v));
    return rows(runQueryPackage(parse(text), { temp: new Map(), table: (k) => tables.get(k), param: () => undefined, attribute: () => undefined, meta: () => null })[0]);
  };
  const row = (Период, УточнениеПериода, Счет, Субконто1, o, t) => ({ Период, УточнениеПериода, Регистратор: 'Документ.Операция.1', Счет, Субконто1, СуммаНачальныйОстатокДт: o, СуммаНачальныйОстатокКт: 0, СуммаОборотДт: t, СуммаОборотКт: 0, СуммаКонечныйОстатокДт: o + t, СуммаКонечныйОстатокКт: 0 });
  assert.deepEqual(given('РегистрБухгалтерии.Хозрасчетный.ОстаткиИОбороты', [row('15.06.2025', 1, 'А', 'х', 0, 3), row('31.12.2025', 2, 'А', 'х', 3, 10)],
    'ВЫБРАТЬ Т.Счет, Т.СуммаНачальныйОстатокДт, Т.СуммаКонечныйОстатокДт ИЗ РегистрБухгалтерии.Хозрасчетный.ОстаткиИОбороты(, , Регистратор) КАК Т'), [['А', 0, 3], ['А', 3, 13]]);
  assert.deepEqual(given('РегистрБухгалтерии.Хозрасчетный.ОборотыДтКт', [{ СчетДт: 'ГТД', СчетКт: '', СуммаОборот: 5, КоличествоОборотДт: 270, КоличествоОборотКт: null }],
    'ВЫБРАТЬ Т.СчетДт, Т.КоличествоОборотДт, Т.КоличествоОборотКт ИЗ РегистрБухгалтерии.Хозрасчетный.ОборотыДтКт КАК Т'), [['ГТД', 270, 0]]);
});

test('ПЕРВЫЕ 0 gives the columns alone', () => {
  const [t] = run('ВЫБРАТЬ ПЕРВЫЕ 0 З.Номер, З.Контрагент.Регион, СУММА(З.Сумма) КАК С ИЗ Документ.Заказ КАК З СГРУППИРОВАТЬ ПО З.Номер, З.Контрагент.Регион');
  assert.deepEqual([t.columns, t.rows.length], [['Номер', 'КонтрагентРегион', 'С'], 0]);
});

test('ИЗ А, Б, В: joined by the equalities of ГДЕ, not row by row', () => {
  const n = 400, ref = (t, i) => `Справочник.${t}.${i}`;
  const tables = mockTables({ 'Справочник.А': Array.from({ length: n }, (_, i) => ({ Ссылка: ref('А', i), Имя: 'а' + i })), 'Справочник.Б': Array.from({ length: n }, (_, i) => ({ Ссылка: ref('Б', i), Имя: 'б' + i })),
    'РегистрСведений.В': Array.from({ length: n }, (_, i) => ({ А: ref('А', i), Б: ref('Б', n - 1 - i), С: i })) }, (v) => mockValue(v));
  const [t] = runQueryPackage(parse('ВЫБРАТЬ А.Имя КАК И1, Б.Имя КАК И2, В.С ИЗ Справочник.А КАК А, Справочник.Б КАК Б, РегистрСведений.В КАК В ГДЕ В.А = А.Ссылка И Б.Ссылка = В.Б И В.С < 3 УПОРЯДОЧИТЬ ПО С'),
    { temp: new Map(), table: (k) => tables.get(k), param: () => undefined, attribute: () => undefined });
  assert.deepEqual(rows(t), [['а0', 'б399', 0], ['а1', 'б398', 1], ['а2', 'б397', 2]]);
  assert.equal(runQueryPackage(parse('ВЫБРАТЬ КОЛИЧЕСТВО(*) КАК К ИЗ Справочник.А КАК А, Справочник.Б КАК Б ГДЕ А.Имя = "а1"'), { temp: new Map(), table: (k) => tables.get(k), param: () => undefined, attribute: () => undefined })[0].rows[0].get('к').v, n);
});

test('В ИЕРАРХИИ over parents that go round ends', () => {
  const ref = (i) => 'Справочник.А.' + i;
  const tables = mockTables({ 'Справочник.А': [{ Ссылка: ref(1), Родитель: ref(1) }, { Ссылка: ref(2), Родитель: ref(3) }, { Ссылка: ref(3), Родитель: ref(2) }, { Ссылка: ref(4), Родитель: ref(5) }] }, (v) => mockValue(v));
  const [t] = runQueryPackage(parse('ВЫБРАТЬ А.Ссылка ИЗ Справочник.А КАК А ГДЕ А.Ссылка В ИЕРАРХИИ (&П)'), { temp: new Map(), table: (k) => tables.get(k), param: () => mockValue(ref(5)), attribute: () => undefined });
  assert.equal(t.rows.length, 1);
});

test('УПОРЯДОЧИТЬ ПО references of several kinds: the order of the base, asked for when it is not known', () => {
  const tables = mockTables({ 'РегистрСведений.Р': [{ Д: 'Документ.Б.1', С: 1 }, { Д: 'Документ.А.1', С: 2 }] }, (v) => mockValue(v));
  const go = (typeOrder) => rows(runQueryPackage(parse('ВЫБРАТЬ Т.С ИЗ РегистрСведений.Р КАК Т УПОРЯДОЧИТЬ ПО Т.Д'), { temp: new Map(), table: (k) => tables.get(k), param: () => undefined, attribute: () => undefined, typeOrder: typeOrder && typeOrder.map(canonRef) })[0]);
  assert.throws(() => go(null), (e) => e.kind === 'order' && e.name === 'Документ.А, Документ.Б');
  assert.deepEqual(go(['документ.б', 'документ.а']), [[1], [2]]);
  assert.deepEqual(go(['документ.а', 'документ.б']), [[2], [1]]);
});
