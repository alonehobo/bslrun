// What 1C:Enterprise does with the constructs the review of 2026-10-04 probed:
// exceptions, loops, branches over shared objects, maps, numbers, conditions
// and data set values. A result the analysis cannot know is to be unknown or
// conditional, never a wrong value given as certain.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfigIndex } from './config-index.mjs';
import { FormAnalyzer } from './form-interpreter.mjs';
import { mockValue } from './mocks.mjs';

const field = (name, id) => '<InputField name="' + name + '" id="' + id + '"></InputField>';

function source(module, common = {}, extra = {}) {
  const body = ['А', 'Б', 'В', 'Г'].map((n, i) => field(n, i + 2)).join('');
  const form = '<Form xmlns="http://v8.1c.ru/8.3/xcf/logform"><Events><Event name="OnCreateAtServer">ПриСозданииНаСервере</Event></Events>'
    + '<ChildItems>' + body + '</ChildItems>'
    + '<Attributes><Attribute name="Объект" id="1"><Type><v8:Type>cfg:DocumentObject.Заказ</v8:Type></Type><MainAttribute>true</MainAttribute></Attribute></Attributes></Form>';
  const files = {
    'Configuration.xml': '<Configuration><ChildObjects>' + Object.keys(common).map((n) => '<CommonModule>' + n + '</CommonModule>').join('') + '</ChildObjects></Configuration>',
    'Documents/Заказ.xml': '<MetaDataObject><Document uuid="1"><Properties><Name>Заказ</Name></Properties><ChildObjects>'
      + '<Attribute uuid="2"><Properties><Name>Комментарий</Name><Type><v8:Type>xs:string</v8:Type></Type></Properties></Attribute>'
      + '<Attribute uuid="3"><Properties><Name>Дата</Name><Type><v8:Type>xs:dateTime</v8:Type></Type></Properties></Attribute>'
      + '</ChildObjects></Document></MetaDataObject>',
    'Documents/Заказ/Forms/Форма/Ext/Form.xml': form,
    'Documents/Заказ/Forms/Форма/Ext/Form/Module.bsl': module,
  };
  for (const [n, text] of Object.entries(common)) files['CommonModules/' + n + '/Ext/Module.bsl'] = text;
  Object.assign(files, extra);
  return { extensions: [], read: (owner, rel) => (owner ? null : files[rel] ?? null), commonModules: () => Object.keys(common) };
}

const proc = (body, extra = '') => '&НаСервере\nПроцедура ПриСозданииНаСервере(Отказ, СтандартнаяОбработка)\n' + body + '\nКонецПроцедуры\n' + extra;
function run(module, opts = {}) {
  return new FormAnalyzer(new ConfigIndex(source(module, opts.common, opts.files)), 'Документ.Заказ.Форма.Форма', { mocks: opts.mocks, newObject: opts.newObject }).run();
}
// item.prop -> [value, conditions] of the effects.
const props = (r, item, prop) => r.effects.filter((e) => e.op === 'setProp' && e.item === item && e.prop === prop).map((e) => [e.value, e.cond.length]);
const certain = (r, item, prop) => props(r, item, prop).filter(([, c]) => !c).map(([v]) => v);

test('exceptions: raised in a called procedure, caught by the caller\'s Попытка', () => {
  const r = run(proc('Попытка\n  Проверить();\n  Элементы.А.Видимость = Ложь;\nИсключение\n  Элементы.Б.Видимость = Ложь;\n  Элементы.В.Заголовок = ОписаниеОшибки();\nКонецПопытки;',
    'Процедура Проверить()\n  ВызватьИсключение "нет прав";\nКонецПроцедуры'));
  assert.deepEqual(props(r, 'А', 'Видимость'), []);
  assert.deepEqual(certain(r, 'Б', 'Видимость'), ['Ложь']);
  assert.match(certain(r, 'В', 'Заголовок')[0], /нет прав/);
});

test('exceptions: an uncaught one ends the handler; the code after the call does not run', () => {
  const r = run(proc('Проверить();\nЭлементы.А.Видимость = Ложь;', 'Процедура Проверить()\n  ВызватьИсключение "нет";\nКонецПроцедуры'));
  assert.deepEqual(props(r, 'А', 'Видимость'), []);
  assert.ok(r.notes.some((n) => /исключение/i.test(n)), r.notes.join('; '));
});

test('exceptions: a property of Неопределено inside Попытка goes to Исключение', () => {
  const r = run(proc('Х = Неопределено;\nПопытка\n  У = Х.Реквизит;\n  Элементы.А.Видимость = Ложь;\nИсключение\n  Элементы.Б.Видимость = Ложь;\nКонецПопытки;'));
  assert.deepEqual(props(r, 'А', 'Видимость'), []);
  assert.deepEqual(certain(r, 'Б', 'Видимость'), ['Ложь']);
});

test('exceptions: raised under an unknown condition guards the code after it', () => {
  const r = run(proc('Если Константы.Флаг.Получить() Тогда\n  ВызватьИсключение "стоп";\nКонецЕсли;\nЭлементы.А.Видимость = Ложь;'));
  assert.deepEqual(props(r, 'А', 'Видимость'), [['Ложь', 1]]);
});

test('loops: Пока and Для with known bounds run every iteration', () => {
  const r = run(proc('Сч = 0;\nПока Сч < 3 Цикл\n  Сч = Сч + 1;\nКонецЦикла;\nЭлементы.А.Заголовок = Строка(Сч);\n'
    + 'Н2 = 0;\nДля Н = 1 По 500 Цикл\n  Н2 = Н2 + 1;\nКонецЦикла;\nЭлементы.Б.Заголовок = Строка(Н2);'));
  assert.deepEqual(certain(r, 'А', 'Заголовок'), ['"3"']);
  assert.deepEqual(certain(r, 'Б', 'Заголовок'), ['"500"']);
});

test('loops: Выборка.Следующий() on the path does not decide the next Следующий(), here or in a procedure called', { timeout: 20_000 }, () => {
  // Each call is the next row: under «Если Выборка.Следующий() Тогда» a loop
  // over the rest is not known to run, nor one of another procedure with a
  // variable of the same name. Taken as true, it ran until the step budget.
  const r = run(proc('Запрос = Новый Запрос("ВЫБРАТЬ 1");\nВыборка = Запрос.Выполнить().Выбрать();\nЕсли Выборка.Следующий() Тогда\n'
    + '  Пока Выборка.Следующий() Цикл\n    Элементы.А.Видимость = Ложь;\n  КонецЦикла;\n  Посчитать();\nКонецЕсли;',
  'Процедура Посчитать()\n  Запрос = Новый Запрос("ВЫБРАТЬ 2");\n  Выборка = Запрос.Выполнить().Выбрать();\n  Пока Выборка.Следующий() Цикл\n    Элементы.Б.Видимость = Ложь;\n  КонецЦикла;\nКонецПроцедуры'));
  // Under the branch and under the loop (a loop not followed).
  assert.deepEqual(props(r, 'А', 'Видимость'), [['Ложь', 2]]);
  assert.deepEqual(props(r, 'Б', 'Видимость'), [['Ложь', 2]]);
});

test('new object: a set the base filled (filledByBase) is the object; without it the analysis runs ОбработкаЗаполнения', () => {
  const files = { 'Documents/Заказ/Ext/ObjectModule.bsl': 'Процедура ОбработкаЗаполнения(ДанныеЗаполнения, СтандартнаяОбработка)\n  Комментарий = "из кода";\nКонецПроцедуры' };
  const module = proc('Элементы.А.Заголовок = Объект.Комментарий;');
  const data = { 'Объект.Ссылка': '<пусто>', 'Объект.Комментарий': 'из базы' };
  assert.deepEqual(certain(run(module, { files, newObject: true, mocks: { data, filledByBase: true } }), 'А', 'Заголовок'), ['"из базы"']);
  assert.deepEqual(certain(run(module, { files, newObject: true, mocks: { data } }), 'А', 'Заголовок'), ['"из кода"']);
});

test('new object: Объект.Ссылка is the empty reference of the owner — ТипЗнч, Пустая(), Метаданные()', () => {
  const module = proc('Если ТипЗнч(Объект.Ссылка) = Тип("ДокументСсылка.Заказ") Тогда\n  Элементы.А.Видимость = Ложь;\nКонецЕсли;\n'
    + 'Если Объект.Ссылка.Пустая() И Не ЗначениеЗаполнено(Объект.Ссылка) Тогда\n  Элементы.Б.Видимость = Ложь;\nКонецЕсли;\n'
    + 'Элементы.В.Заголовок = Объект.Ссылка.Метаданные().Имя;');
  // Without a data set and with one the base filled ("<пусто>" there is the same reference).
  for (const mocks of [undefined, { data: { 'Объект.Ссылка': '<пусто>' }, filledByBase: true }]) {
    const r = run(module, { newObject: true, mocks });
    assert.deepEqual(certain(r, 'А', 'Видимость'), ['Ложь']);
    assert.deepEqual(certain(r, 'Б', 'Видимость'), ['Ложь']);
    assert.deepEqual(certain(r, 'В', 'Заголовок'), ['"Заказ"']);
  }
});

test('branches: after «Если Не X Тогда Возврат» the code runs under X; «Если X» there is not explored the other way', () => {
  const r = run(proc('Если Не ЗначениеЗаполнено(Константы.Х.Получить()) Тогда\n  Возврат;\nКонецЕсли;\n'
    + 'Если ЗначениеЗаполнено(Константы.Х.Получить()) Тогда\n  Элементы.А.Видимость = Ложь;\nИначе\n  Элементы.Б.Видимость = Ложь;\nКонецЕсли;'));
  assert.deepEqual(props(r, 'А', 'Видимость'), [['Ложь', 1]]);
  assert.deepEqual(props(r, 'Б', 'Видимость'), []);
});

test('loops: a loop over what the analysis cannot count gives no certain value of its body', () => {
  const r = run(proc('Сч = 0;\nДля Каждого Стр Из Константы.Список.Получить() Цикл\n  Сч = Сч + 1;\nКонецЦикла;\nЭлементы.А.Заголовок = Строка(Сч);'));
  assert.deepEqual(certain(r, 'А', 'Заголовок').filter((v) => !/⟨/.test(v)), []);
});

test('branches: an object changed in both branches of an unknown condition is not the last branch\'s', () => {
  const r = run(proc('С = Новый Структура("Х", 1);\nЕсли Константы.Флаг.Получить() Тогда\n  С.Х = 2;\nИначе\n  С.Х = 3;\nКонецЕсли;\nЭлементы.А.Заголовок = Строка(С.Х);'));
  assert.deepEqual(certain(r, 'А', 'Заголовок').filter((v) => !/⟨/.test(v)), []);
});

test('branches: an item property written under a condition is not certain afterwards', () => {
  const r = run(proc('Если Константы.Флаг.Получить() Тогда\n  Элементы.А.Видимость = Ложь;\nКонецЕсли;\nЕсли Элементы.А.Видимость Тогда\n  Элементы.Б.Видимость = Ложь;\nКонецЕсли;'));
  assert.deepEqual(props(r, 'Б', 'Видимость').map(([v, c]) => [v, c > 0]), [['Ложь', true]]);
});

test('conditions: the same parameter name in two procedures is two conditions', () => {
  const r = run(proc('Внешняя(Константы.ФлагА.Получить());',
    'Процедура Внешняя(Значение)\n  Если Значение Тогда\n    Внутренняя(Константы.ФлагБ.Получить());\n  КонецЕсли;\nКонецПроцедуры\n'
    + 'Процедура Внутренняя(Значение)\n  Если Значение Тогда\n    Элементы.А.Видимость = Ложь;\n  Иначе\n    Элементы.Б.Видимость = Ложь;\n  КонецЕсли;\nКонецПроцедуры'));
  assert.deepEqual(props(r, 'А', 'Видимость').map(([v, c]) => [v, c]), [['Ложь', 2]]);
  assert.deepEqual(props(r, 'Б', 'Видимость').map(([v, c]) => [v, c]), [['Ложь', 2]]);
  // The data set decides them by what they are, not by the parameter's name.
  const m = run(proc('Внешняя(Константы.ФлагА.Получить());',
    'Процедура Внешняя(Значение)\n  Если Значение Тогда\n    Элементы.А.Видимость = Ложь;\n  КонецЕсли;\nКонецПроцедуры'), { mocks: { data: { 'Константы.ФлагА': true } } });
  assert.deepEqual(props(m, 'А', 'Видимость'), [['Ложь', 0]]);
});

test('maps: Соответствие keys are values, strings by case', () => {
  const r = run(proc('С = Новый Соответствие;\nС.Вставить("К", 1);\nС.Вставить("к", 2);\nЭлементы.А.Заголовок = Строка(С.Количество());\nЭлементы.Б.Заголовок = Строка(С["К"]);\n'
    + 'Д = Новый Структура;\nД.Вставить("К", 1);\nД.Вставить("к", 2);\nЭлементы.В.Заголовок = Строка(Д.Количество());'));
  assert.deepEqual(certain(r, 'А', 'Заголовок'), ['"2"']);
  assert.deepEqual(certain(r, 'Б', 'Заголовок'), ['"1"']);
  assert.deepEqual(certain(r, 'В', 'Заголовок'), ['"1"']);
});

test('numbers: decimal sums compare as 1C does', () => {
  const r = run(proc('Если 0.1 + 0.2 = 0.3 Тогда Элементы.А.Видимость = Ложь; КонецЕсли;\nЭлементы.Б.Заголовок = Строка(1.1 * 3);'));
  assert.deepEqual(certain(r, 'А', 'Видимость'), ['Ложь']);
  assert.deepEqual(certain(r, 'Б', 'Заголовок'), ['"3,3"']);
});

test('recursion with known arguments goes as deep as it needs', () => {
  const r = run(proc('Элементы.А.Заголовок = Строка(Ф(10));', 'Функция Ф(Н)\n  Если Н = 0 Тогда Возврат 0; КонецЕсли;\n  Возврат Ф(Н - 1) + 1;\nКонецФункции'));
  assert.deepEqual(certain(r, 'А', 'Заголовок'), ['"10"']);
});

test('data set: a call answered whatever the spaces of the code; values typed by the metadata', () => {
  const common = { 'ОбщийМодуль1': 'Функция Разрешено(Имя) Экспорт\n  Возврат РольДоступна(Имя) И Константы.Ф.Получить();\nКонецФункции' };
  const r = run(proc('Если ОбщийМодуль1.Разрешено( "Х" ) Тогда Элементы.А.Видимость = Ложь; КонецЕсли;'), { common, mocks: { calls: { 'ОбщийМодуль1.Разрешено("Х")': true } } });
  assert.deepEqual(props(r, 'А', 'Видимость'), [['Ложь', 0]]);
  const t = run(proc('Если ТипЗнч(Объект.Комментарий) = Тип("Строка") Тогда Элементы.А.Видимость = Ложь; КонецЕсли;\n'
    + 'Если ТипЗнч(Объект.Дата) = Тип("Дата") Тогда Элементы.Б.Видимость = Ложь; КонецЕсли;'), { mocks: { data: { 'Объект.Комментарий': '01.02.2024', 'Объект.Дата': '2024-02-01' } } });
  assert.deepEqual(certain(t, 'А', 'Видимость'), ['Ложь']);
  assert.deepEqual(certain(t, 'Б', 'Видимость'), ['Ложь']);
  assert.equal(mockValue('2024-02-01T10:30:00').v, '20240201103000');
});

test('branches: «set the property when it differs» leaves the value on both paths, unconditionally', () => {
  const common = { 'Сеттер': 'Процедура Установить(Элементы, Имя, Свойство, Значение) Экспорт\n  Элемент = Элементы.Найти(Имя);\n  Если Элемент <> Неопределено И Элемент[Свойство] <> Значение Тогда\n    Элемент[Свойство] = Значение;\n  КонецЕсли;\nКонецПроцедуры' };
  const r = run(proc('Сеттер.Установить(Элементы, "А", "Видимость", Константы.Флаг.Получить());\nЕсли Элементы.А.Видимость = Константы.Флаг.Получить() Тогда Элементы.Б.Видимость = Ложь; КонецЕсли;'), { common });
  assert.deepEqual(props(r, 'А', 'Видимость').map(([, c]) => c), [0]);
});

test('names: a name set on one path of two is that name, under its condition', () => {
  const r = run(proc('С = Новый Структура("Имя", "");\nЕсли Константы.Флаг.Получить() Тогда\n  С.Имя = "Реквизит1";\nКонецЕсли;\n'
    + 'Добавляемые = Новый Массив;\nДобавляемые.Добавить(Новый РеквизитФормы(С.Имя, Новый ОписаниеТипов("Строка")));\nИзменитьРеквизиты(Добавляемые);'));
  const added = r.effects.filter((e) => e.op === 'addAttribute');
  assert.deepEqual(added.map((e) => [e.name, e.cond.length > 0]), [['Реквизит1', true]]);
});

test('refusal: Отказ = Истина at creation means the form does not open; under an unknown option it may not', () => {
  const module = proc('Если ПолучитьФункциональнуюОпцию("ПартнерыКакКонтрагенты") Тогда\n  Отказ = Истина;\n  Возврат;\nКонецЕсли;\nЭлементы.А.Видимость = Ложь;');
  assert.equal(run(module, { mocks: { options: { 'ПартнерыКакКонтрагенты': true } } }).refused, true);
  assert.equal(run(module, { mocks: { options: { 'ПартнерыКакКонтрагенты': false } } }).refused, false);
  assert.equal(run(module).refused, null);
});

test('new object: fill values of the metadata and ОбработкаЗаполнения of the object module come before the form', () => {
  const form = '<Form xmlns="http://v8.1c.ru/8.3/xcf/logform"><Events><Event name="OnCreateAtServer">ПриСозданииНаСервере</Event></Events><ChildItems>'
    + '<InputField name="А" id="2"></InputField><InputField name="Б" id="3"></InputField></ChildItems>'
    + '<Attributes><Attribute name="Объект" id="1"><Type><v8:Type>cfg:DocumentObject.Заказ</v8:Type></Type><MainAttribute>true</MainAttribute></Attribute></Attributes></Form>';
  const files = {
    'Configuration.xml': '<Configuration><ChildObjects></ChildObjects></Configuration>',
    'Documents/Заказ.xml': '<MetaDataObject><Document uuid="1"><Properties><Name>Заказ</Name></Properties><ChildObjects>'
      + '<Attribute uuid="2"><Properties><Name>Вид</Name><Type><v8:Type>xs:string</v8:Type></Type><FillValue xsi:type="xs:string">Обычный</FillValue></Properties></Attribute>'
      + '<Attribute uuid="3"><Properties><Name>Срочно</Name><Type><v8:Type>xs:boolean</v8:Type></Type></Properties></Attribute>'
      + '</ChildObjects></Document></MetaDataObject>',
    'Documents/Заказ/Ext/ObjectModule.bsl': 'Процедура ОбработкаЗаполнения(ДанныеЗаполнения, СтандартнаяОбработка)\n  Если ДанныеЗаполнения = Неопределено Тогда\n    УстановитьСрочность();\n  КонецЕсли;\nКонецПроцедуры\nПроцедура УстановитьСрочность()\n  ЭтотОбъект.Срочно = Вид = "Обычный";\nКонецПроцедуры',
    'Documents/Заказ/Forms/Форма/Ext/Form.xml': form,
    'Documents/Заказ/Forms/Форма/Ext/Form/Module.bsl': proc('Элементы.А.Видимость = Объект.Срочно;\nЭлементы.Б.Заголовок = Объект.Вид;'),
  };
  const src = { extensions: [], read: (o, rel) => (o ? null : files[rel] ?? null), commonModules: () => [] };
  const r = new FormAnalyzer(new ConfigIndex(src), 'Документ.Заказ.Форма.Форма', { newObject: true }).run();
  assert.deepEqual(certain(r, 'А', 'Видимость'), ['Истина']);
  assert.deepEqual(certain(r, 'Б', 'Заголовок'), ['"Обычный"']);
  // A stored object is not filled again.
  const stored = new FormAnalyzer(new ConfigIndex(src), 'Документ.Заказ.Форма.Форма', { mocks: { data: { 'Объект.Ссылка': '<заполнено>', 'Объект.Вид': 'Особый' } } }).run();
  assert.deepEqual(certain(stored, 'Б', 'Заголовок'), ['"Особый"']);
});

test('new object: Параметры.Ключ is the empty reference of the form\'s owner', () => {
  const r = new FormAnalyzer(new ConfigIndex(source(proc('Если Параметры.Свойство("Ключ") Тогда\n  МД = Метаданные.НайтиПоТипу(ТипЗнч(Параметры.Ключ));\n  Элементы.А.Заголовок = МД.ПолноеИмя();\n  Если Параметры.Ключ.Пустая() Тогда Элементы.Б.Видимость = Ложь; КонецЕсли;\nКонецЕсли;'))),
    'Документ.Заказ.Форма.Форма', { newObject: true }).run();
  assert.deepEqual(certain(r, 'А', 'Заголовок'), ['"Документ.Заказ"']);
  assert.deepEqual(certain(r, 'Б', 'Видимость'), ['Ложь']);
});

test('types: an unknown type list is not an empty one; Документы.X.ПустаяСсылка() has the object\'s type', () => {
  const r = run(proc('Опис = Новый ОписаниеТипов(Внешний.Типы());\nЭлементы.А.Заголовок = Опис.СодержитТип(Тип("Строка"));\n'
    + 'Пустая = Документы.Заказ.ПустаяСсылка();\nЭлементы.Б.Заголовок = ТипЗнч(Пустая) = Тип("ДокументСсылка.Заказ");\nЭлементы.В.Видимость = ЗначениеЗаполнено(Пустая);'));
  assert.deepEqual(certain(r, 'А', 'Заголовок').filter((v) => v === 'Ложь'), []);
  assert.deepEqual(certain(r, 'Б', 'Заголовок'), ['Истина']);
  assert.deepEqual(certain(r, 'В', 'Видимость'), ['Ложь']);
});

test('metadata: Реквизиты.Найти answers from the descriptor', () => {
  const r = run(proc('Р = Метаданные.Документы.Заказ.Реквизиты;\nЭлементы.А.Видимость = Р.Найти("Комментарий") <> Неопределено;\nЭлементы.Б.Видимость = Р.Найти("Нет") <> Неопределено;'));
  assert.deepEqual(certain(r, 'А', 'Видимость'), ['Истина']);
  assert.deepEqual(certain(r, 'Б', 'Видимость'), ['Ложь']);
});

test('exceptions: a call raising after a conditional Возврат leaves the method with the other path\'s value', () => {
  const r = run(proc('Элементы.А.Заголовок = Значение();\nЭлементы.Б.Видимость = Ложь;',
    'Функция Значение()\n  Если Внешний.Флаг() Тогда\n    Возврат "есть";\n  КонецЕсли;\n  Возврат Ошибка();\nКонецФункции\nФункция Ошибка()\n  ВызватьИсключение "нет";\nКонецФункции'));
  assert.deepEqual(certain(r, 'А', 'Заголовок'), ['"есть"']);
  assert.deepEqual(certain(r, 'Б', 'Видимость'), ['Ложь']);
});

test('functional options: a parameterized read is not the set\'s value', () => {
  const r = run(proc('Элементы.А.Видимость = ПолучитьФункциональнуюОпцию("Опция");\nЭлементы.Б.Видимость = ПолучитьФункциональнуюОпцию("Опция", Новый Структура("П", 1));'),
    { mocks: { options: { Опция: false } } });
  assert.deepEqual(certain(r, 'А', 'Видимость'), ['Ложь']);
  assert.ok(!certain(r, 'Б', 'Видимость').includes('Ложь'));
});

test('types: a tabular section of the form data is a ДанныеФормыКоллекция, not an array', () => {
  // БСП's ПакетнаяОбработкаТабличнойЧасти branches on these types; «Массив» made it raise.
  const doc = '<MetaDataObject><Document uuid="1"><Properties><Name>Заказ</Name></Properties><ChildObjects>'
    + '<TabularSection uuid="5"><Properties><Name>Товары</Name></Properties><ChildObjects>'
    + '<Attribute uuid="6"><Properties><Name>К</Name><Type><v8:Type>xs:decimal</v8:Type></Type></Properties></Attribute>'
    + '</ChildObjects></TabularSection></ChildObjects></Document></MetaDataObject>';
  const r = run(proc('Элементы.А.Заголовок = Строка(ТипЗнч(Объект.Товары));\nЭлементы.Б.Видимость = ТипЗнч(Объект.Товары) = Тип("ДанныеФормыКоллекция");'),
    { newObject: true, files: { 'Documents/Заказ.xml': doc } });
  assert.deepEqual(certain(r, 'А', 'Заголовок'), ['"Данные формы коллекция"']);
  assert.deepEqual(certain(r, 'Б', 'Видимость'), ['Истина']);
});
