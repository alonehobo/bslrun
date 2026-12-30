// The composition of a variable's value for the editor's hover (value-shape.mjs):
// a query's fields and columns, a value table's columns, a structure's fields,
// the items of arrays, value lists and maps, cut at the limit with their count.
import test from 'node:test';
import assert from 'node:assert/strict';
import './bsl-query-schema-node.mjs';
import { ConfigIndex } from './config-index.mjs';
import { valueShapeAt } from './value-shape.mjs';

const MD = 'xmlns="http://v8.1c.ru/8.3/MDClasses" xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:cfg="http://v8.1c.ru/8.1/data/enterprise/current-config"';
const rel = 'Reports/Отчет/Ext/ObjectModule.bsl';

function index(body) {
  const files = {
    'Configuration.xml': `<MetaDataObject ${MD}><Configuration><ChildObjects><Catalog>Товары</Catalog><Report>Отчет</Report></ChildObjects></Configuration></MetaDataObject>`,
    'Catalogs/Товары.xml': `<MetaDataObject ${MD}><Catalog uuid="1"><Properties><Name>Товары</Name><CodeLength>9</CodeLength><CodeType>String</CodeType>`
      + '<DescriptionLength>100</DescriptionLength></Properties><ChildObjects></ChildObjects></Catalog></MetaDataObject>',
    [rel]: 'Процедура Заполнить() Экспорт\n' + body + '\n\nКонецПроцедуры',
  };
  return new ConfigIndex({ extensions: [], read: (owner, p) => (owner === '' && p in files ? files[p] : null), commonModules: () => [] });
}
// The shape of `variable` on the empty line after the body.
const shape = (body, variable, limit) => valueShapeAt(index(body), { rel, line: body.split('\n').length + 2, variable, limit });

test('a query result unloaded: a value table of the query columns, its rows not known', () => {
  const s = shape('Запрос = Новый Запрос("ВЫБРАТЬ Т.Ссылка КАК Товар, Т.Наименование ИЗ Справочник.Товары КАК Т");\nТаблица = Запрос.Выполнить().Выгрузить();', 'Таблица');
  assert.deepEqual(s, { type: 'ТаблицаЗначений', part: 'columns', exact: false, list: [{ name: 'Товар', type: 'СправочникСсылка.Товары' }, { name: 'Наименование', type: 'Строка(100)' }], total: 2, more: 0 });
});

test('a value table built in code: its columns with their types, its rows counted', () => {
  const s = shape(`Т = Новый ТаблицаЗначений;
Т.Колонки.Добавить("Имя", Новый ОписаниеТипов("Строка", , Новый КвалификаторыСтроки(20)));
Т.Колонки.Добавить("Сумма");
Т.Добавить().Имя = "а";`, 'Т');
  assert.deepEqual(s.list, [{ name: 'Имя', type: 'Строка(20)' }, { name: 'Сумма', type: '' }]);
  assert.equal(s.rows, 1);
});

test('a structure: its fields with their values; a map by its keys', () => {
  assert.deepEqual(shape('С = Новый Структура("А, Б", 1, "два");\nС.Вставить("В", Новый Массив);', 'С'),
    { type: 'Структура', part: 'fields', exact: true, list: [{ name: 'А', text: '1' }, { name: 'Б', text: '"два"' }, { name: 'В', text: 'Массив (0)' }], total: 3, more: 0 });
  const m = shape('С = Новый Соответствие;\nС.Вставить("к", Истина);', 'С');
  assert.equal(m.type, 'Соответствие');
  assert.deepEqual(m.list, [{ name: 'к', text: 'Истина' }]);
});

test('an array cut at the limit tells how many there are; a value list shows the presentations', () => {
  const a = shape('М = Новый Массив;\nДля Н = 1 По 30 Цикл\n\tМ.Добавить(Н * 2);\nКонецЦикла;', 'М', 5);
  assert.deepEqual([a.type, a.total, a.more, a.list.map((x) => x.text).join(' ')], ['Массив', 30, 25, '2 4 6 8 10']);
  const l = shape('С = Новый СписокЗначений;\nС.Добавить(1, "Один");\nС.Добавить("x");', 'С');
  assert.deepEqual(l, { type: 'СписокЗначений', part: 'items', exact: true, list: [{ text: '1', name: 'Один' }, { text: '"x"' }], total: 2, more: 0 });
});

test('a value of no collection or a value not known: nothing', () => {
  assert.equal(shape('Х = 1;', 'Х'), null);
  assert.equal(shape('Х = Неизвестная();', 'Х'), null);
});

test('a selection: the query fields; a field read from it is of its column type', () => {
  const body = `Запрос = Новый Запрос("ВЫБРАТЬ Т.Ссылка КАК Товар ИЗ Справочник.Товары КАК Т");
Выборка = Запрос.Выполнить().Выбрать();
Список = Новый СписокЗначений;
Пока Выборка.Следующий() Цикл
	Список.Добавить(Выборка.Товар);
КонецЦикла;`;
  assert.deepEqual(shape(body, 'Выборка'), { type: 'ВыборкаИзРезультатаЗапроса', part: 'fields', exact: true, list: [{ name: 'Товар', type: 'СправочникСсылка.Товары' }], total: 1, more: 0 });
  assert.deepEqual(shape(body, 'Список').list, [{ text: '? СправочникСсылка.Товары' }]);
});

test('a count that depends on a loop the analysis cannot run is not exact', () => {
  const s = shape('С = Новый СписокЗначений;\nПока Условие() Цикл\n\tС.Добавить(1);\nКонецЦикла;', 'С');
  assert.equal(s.exact, false);
});
