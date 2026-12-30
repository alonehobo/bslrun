// The interpreter as a checker of code (2026-10-06): errors of the platform
// found without 1C, with the conditions of their paths.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfigIndex } from './config-index.mjs';
import { checkModule } from './code-check.mjs';
import { evaluateAt } from './query-from-code.mjs';
import { parseModule } from './bsl-parser.mjs';

const MODULE = [
  'Функция Сумма(Строки) Экспорт',            // 1
  '\tИтог = 0;',                               // 2
  '\tДля Каждого Стр Из Строки Цикл',          // 3
  '\t\tИтог = Итог + Стр.Сумма;',             // 4
  '\tКонецЦикла;',                             // 5
  '\tВозврат Итог;',                           // 6
  'КонецФункции',                              // 7
  '',                                          // 8
  'Функция Ошибки(Режим) Экспорт',            // 9
  '\tТекст = "abc";',                          // 10
  '\tЕсли Режим Тогда',                        // 11
  '\t\tДлина = Текст.Длина;',                 // 12
  '\tКонецЕсли;',                              // 13
  '\tПопытка',                                 // 14
  '\t\tЧисло = 1 / 0;',                        // 15
  '\tИсключение',                              // 16
  '\tКонецПопытки;',                           // 17
  '\tДля Каждого Символ Из Текст Цикл',        // 18
  '\tКонецЦикла;',                             // 19
  '\tВозврат Сумма(Новый Массив);',            // 20
  'КонецФункции'].join('\n');
const index = () => new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : {
  'Configuration.xml': '<Configuration><ChildObjects><CommonModule>М</CommonModule></ChildObjects></Configuration>',
  'CommonModules/М/Ext/Module.bsl': MODULE }[rel] ?? null), commonModules: () => ['М'] });

test('the platform errors of a module: where, on which path, taken by a Попытка or not', () => {
  const report = checkModule(index(), { rel: 'CommonModules/М/Ext/Module.bsl' });
  const lines = report.errors.map((e) => [e.line, e.message, e.conds.join(';'), e.handled]);
  assert.deepEqual(lines, [
    [12, 'Значение не является значением объектного типа (Длина)', 'Режим', false],
    // The path of Режим ends at line 12: the rest runs when it is Ложь.
    [15, 'Деление на 0', 'НЕ (Режим)', true],
    [18, 'Итератор для значения не определен', 'НЕ (Режим)', false],
  ]);
  // A loop over a collection the analysis does not know reads nothing wrong.
  assert.equal(report.errors.some((e) => e.line === 4), false);
});

test('a real error and two values the analysis does not know (no false error)', () => {
  const src = [
    'Функция Виды(Отбор) Экспорт',                                  // 1
    '\tЕсли Отбор <> Неопределено Тогда',                          // 2
    '\t\tТекст = "ИСТИНА";',                                         // 3
    '\tИначе',                                                       // 4
    '\t\tДля Каждого КЗ Из Отбор Цикл',                             // 5
    '\t\tКонецЦикла;',                                               // 6
    '\tКонецЕсли;',                                                  // 7
    '\tСвойства = Новый Структура(ПараметрыСеанса.Операции);',      // 8
    '\tДата = Свойства.ДатаДобавления;',                            // 9
    '\tФО = ПолучитьФункциональнуюОпцию(Отбор.Имя);',               // 10
    '\tВозврат ФО И Истина;',                                        // 11
    'КонецФункции'].join('\n');
  const idx = new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : {
    'Configuration.xml': '<Configuration><ChildObjects><CommonModule>М</CommonModule></ChildObjects></Configuration>',
    'CommonModules/М/Ext/Module.bsl': src }[rel] ?? null), commonModules: () => ['М'] });
  const report = checkModule(idx, { rel: 'CommonModules/М/Ext/Module.bsl' });
  // The inverted condition: the loop runs over Неопределено.
  assert.deepEqual(report.errors.map((e) => [e.line, e.message, e.conds]), [[5, 'Итератор для значения не определен', ['НЕ (Отбор <> Неопределено)']]]);
});

// Rules found against 1C on the AT base (toolkit, 2026-10-06): no false errors
// from the metadata of members, an index of an item not known, a key with blanks,
// the form ОткрытьФорму gives; an exception of a function called for its value
// reaches the caller.
test('metadata members, value list index, structure key blanks, ОткрытьФорму: no false errors; an exception reaches the caller', () => {
  const attr = (name, type) => '<Attribute uuid="x"><Properties><Name>' + name + '</Name><Type>' + type + '</Type></Properties></Attribute>';
  const doc = '<MetaDataObject><Document><Properties><Name>Д</Name><Synonym><v8:item><v8:lang>ru</v8:lang><v8:content>Документы Д</v8:content></v8:item></Synonym>'
    + '<ObjectPresentation><v8:item><v8:lang>ru</v8:lang><v8:content>Документ Д</v8:content></v8:item></ObjectPresentation></Properties><ChildObjects>'
    + attr('Имя', '<v8:Type>xs:string</v8:Type>')
    + attr('Основание', '<v8:Type>cfg:DocumentRef.А</v8:Type><v8:Type>cfg:DocumentRef.Б</v8:Type>')
    + attr('Владелец', '<v8:TypeSet>cfg:DefinedType.Один</v8:TypeSet>')
    + '</ChildObjects></Document></MetaDataObject>';
  const src = [
    'Функция Имя() Экспорт',                                                                   // 1
    '\tВозврат Метаданные.Документы.Д.Реквизиты.Имя.ПолноеИмя();',                          // 2
    'КонецФункции',                                                                            // 3
    'Функция Составной() Экспорт',                                                             // 4
    '\tН = Тип("Неопределено");',                                                             // 5
    '\tВозврат Строка(Метаданные.Документы.Д.Реквизиты.Основание.Тип.СодержитТип(Н)) + Метаданные.Документы.Д.Реквизиты.Владелец.Тип.СодержитТип(Н);', // 6
    'КонецФункции',                                                                            // 7
    'Функция Элемент(Зн) Экспорт',                                                             // 8
    '\tСписок = Новый СписокЗначений; Список.Добавить(1);',                                  // 9
    '\tЭл = Список.НайтиПоЗначению(Зн);',                                                     // 10
    '\tЕсли Эл <> Неопределено Тогда',                                                        // 11
    '\t\tВозврат Список.Получить(Список.Индекс(Эл)).Значение;',                             // 12
    '\tКонецЕсли;',                                                                            // 13
    'КонецФункции',                                                                            // 14
    'Функция Ключ() Экспорт',                                                                  // 15
    '\tС = Новый Структура; С.Вставить("К" + Символы.Таб, 1);',                             // 16
    '\tВозврат С.К;',                                                                          // 17
    'КонецФункции',                                                                            // 18
    'Функция Модуль(Имя) Экспорт',                                                             // 19
    '\tЕсли Метаданные.ОбщиеМодули.Найти(Имя) = Неопределено Тогда',                         // 20
    '\t\tВызватьИсключение "Нет модуля " + Имя;',                                             // 21
    '\tКонецЕсли;',                                                                            // 22
    '\tВозврат Имя;',                                                                          // 23
    'КонецФункции',                                                                            // 24
    'Функция Вызов() Экспорт',                                                                 // 25
    '\tВозврат Модуль("М") + Модуль("Тест");',                                                // 26
    'КонецФункции',                                                                            // 27
    'Функция Типы() Экспорт',                                                                  // 28
    '\tВозврат СтрЗаменить("%1|", "%1", ТипЗнч(Неопределено)) + Строка(Тип("ДокументСсылка.Д")) + "|" + Строка(Тип("ДокументОбъект.Д"));', // 29
    'КонецФункции'].join('\n');
  const client = ['Процедура Открыть() Экспорт', '\tФорма = ОткрытьФорму("ОбщаяФорма.Ф");', '\tФорма.Обновить();', 'КонецПроцедуры'].join('\n');
  const files = {
    'Configuration.xml': '<Configuration><ChildObjects><CommonModule>М</CommonModule><CommonModule>К</CommonModule></ChildObjects></Configuration>',
    'CommonModules/М.xml': '<CommonModule/>', 'CommonModules/М/Ext/Module.bsl': src, 'CommonModules/К/Ext/Module.bsl': client,
    'Documents/Д.xml': doc, 'DefinedTypes/Один.xml': '<DefinedType><Type><v8:Type>cfg:CatalogRef.С</v8:Type></Type></DefinedType>',
  };
  const idx = new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : files[rel] ?? null), commonModules: () => ['М', 'К'] });
  const report = checkModule(idx, { rel: 'CommonModules/М/Ext/Module.bsl' });
  assert.deepEqual(report.errors, []);
  assert.deepEqual(checkModule(idx, { rel: 'CommonModules/К/Ext/Module.bsl' }).errors, []);
  const at = (variable, line) => evaluateAt(idx, { rel: 'CommonModules/М/Ext/Module.bsl', line, variable });
  assert.equal(at('Имя', 1).display, 'Документ.Д.Реквизит.Имя');
  assert.equal(at('Составной', 4).display, 'ДаНет');
  assert.equal(at('Ключ', 15).display, '1');
  // Строка(Тип) as 1C gives it: «Не определено», the object's presentation, the kind and the synonym.
  assert.equal(at('Типы', 28).display, 'Не определено|Документ Д|Документ объект: Документы Д');
  const call = at('Вызов', 25);
  assert.match(call.error, /Нет модуля Тест/);
});

// A function whose paths return different structures gives one with the keys
// of them all: a key no path has is missing (a real error), one a path has is not.
test('the structures the paths of a function return are joined by their keys', () => {
  const src = ['Функция Сведения(Док) Экспорт',
    '  С = Новый Структура("Вид, Подписи", 1, 2);',
    '  Если Не ЗначениеЗаполнено(Док) Тогда', '    Возврат С;', '  КонецЕсли;',
    '  С.Вставить("Актуальный", Док);',
    '  Возврат С;',
    'КонецФункции',
    'Процедура Загрузка(Док) Экспорт',
    '  С = Сведения(Док);',
    '  Если С.Актуальный = 1 Тогда КонецЕсли;',
    '  Если С.ТипДокумента = 1 Тогда КонецЕсли;',
    'КонецПроцедуры'].join('\n');
  const files = { 'Configuration.xml': '<Configuration/>', 'CommonModules/М/Ext/Module.bsl': src };
  const idx = new ConfigIndex({ extensions: [], read: (o, r) => (o ? null : files[r] ?? null), commonModules: () => ['М'] });
  const report = checkModule(idx, { rel: 'CommonModules/М/Ext/Module.bsl', methods: ['Загрузка'] });
  assert.deepEqual(report.errors.map((e) => [e.line, e.message]), [[12, 'Поле объекта не обнаружено (ТипДокумента)']]);
});

// A property, an element or a row's column given to a parameter by reference
// takes what the procedure assigned (checked in 1C, 2026-10-06).
test('a parameter by reference writes back to a property, an array element and a table column', () => {
  const src = ['Функция Т() Экспорт',
    '  С = Новый Структура("А", 1); П(С.А);',
    '  М = Новый Массив; М.Добавить(1); П(М[0]);',
    '  Т = Новый ТаблицаЗначений; Т.Колонки.Добавить("К"); Т.Добавить().К = 1; П(Т[0].К);',
    '  З = Новый Структура("А", 1); ПЗнач(З.А);',
    '  Возврат Строка(С.А) + М[0] + Т[0].К + З.А;',
    'КонецФункции',
    'Процедура П(Х) Экспорт', '  Х = 5;', 'КонецПроцедуры',
    'Процедура ПЗнач(Знач Х) Экспорт', '  Х = 5;', 'КонецПроцедуры'].join('\n');
  const files = { 'Configuration.xml': '<Configuration/>', 'CommonModules/М/Ext/Module.bsl': src };
  const idx = new ConfigIndex({ extensions: [], read: (o, r) => (o ? null : files[r] ?? null), commonModules: () => ['М'] });
  assert.equal(evaluateAt(idx, { rel: 'CommonModules/М/Ext/Module.bsl', line: 1, variable: 'Т' }).display, '5551');
});

// Асинх (2026-10-06): a method gives an Обещание, Ждать its value or exception;
// a question to the user is a question of the evaluation (the default button
// until answered) and both of its branches in the check; an Обещание compared
// or read as Булево without Ждать is reported.
test('Асинх methods, Ждать and the questions of the code to the user', () => {
  const src = [
    'Асинх Функция Получить(Х) Экспорт',            // 1
    '\tЕсли Х = 0 Тогда',                            // 2
    '\t\tВызватьИсключение "ноль";',                 // 3
    '\tКонецЕсли;',                                  // 4
    '\tВозврат Х * 2;',                              // 5
    'КонецФункции',                                  // 6
    'Асинх Функция Вызов() Экспорт',                 // 7
    '\tП = Получить(1);',                            // 8
    '\tР = Ждать П;',                                // 9
    '\tПопытка',                                     // 10
    '\t\tЖдать Получить(0);',                        // 11
    '\tИсключение',                                  // 12
    '\t\tР = Р + 100;',                              // 13
    '\tКонецПопытки;',                               // 14
    '\tВозврат Р;',                                  // 15
    'КонецФункции',                                  // 16
    'Асинх Процедура Спросить() Экспорт',            // 17
    '\tЕсли ВопросАсинх("Удалить?", РежимДиалогаВопрос.ДаНет) = КодВозвратаДиалога.Да Тогда', // 18
    '\tКонецЕсли;',                                  // 19
    '\tОтвет = Ждать ВопросАсинх("Удалить?", РежимДиалогаВопрос.ДаНет);', // 20
    '\tЕсли Ответ = КодВозвратаДиалога.Да Тогда',    // 21
    '\t\tТ = 1 / 0;',                                // 22
    '\tКонецЕсли;',                                  // 23
    '\tФайл = Новый Файл("x"); Есть = Файл.СуществуетАсинх();', // 24
    '\tЕсли Есть Тогда КонецЕсли;',                  // 25
    'КонецПроцедуры',                                // 26
    'Асинх Функция Ответ() Экспорт',                 // 27
    '\tВозврат Ждать ВопросАсинх("Продолжить?", РежимДиалогаВопрос.ДаНетОтмена, , КодВозвратаДиалога.Нет);', // 28
    'КонецФункции'].join('\n');
  const files = { 'Configuration.xml': '<Configuration/>', 'CommonModules/М/Ext/Module.bsl': src };
  const idx = new ConfigIndex({ extensions: [], read: (o, r) => (o ? null : files[r] ?? null), commonModules: () => ['М'] });
  const rel = 'CommonModules/М/Ext/Module.bsl';
  assert.equal(evaluateAt(idx, { rel, line: 7, variable: 'Вызов' }).display, 'Обещание: 102');
  const r = evaluateAt(idx, { rel, line: 27, variable: 'Ответ' });
  assert.equal(r.display, 'Обещание: КодВозвратаДиалога.Нет');
  assert.deepEqual(r.dialogs.map((d) => [d.question, d.variants.map((x) => x.text).join('/'), d.default]),
    [['Ответ на вопрос: Продолжить?', 'Да/Нет/Отмена', 'КодВозвратаДиалога.Нет']]);
  const given = { values: { 'Ответ на вопрос: Продолжить?': 'КодВозвратаДиалога.Отмена' } };
  assert.equal(evaluateAt(idx, { rel, line: 27, variable: 'Ответ', mocks: given }).display, 'Обещание: КодВозвратаДиалога.Отмена');
  assert.deepEqual(checkModule(idx, { rel }).errors.map((e) => [e.line, !!e.warning, e.conds.join(';')]), [
    [18, true, ''],
    [22, false, 'Ответ = КодВозвратаДиалога.Да'],
    [25, false, 'НЕ (Ответ = КодВозвратаДиалога.Да)'],
  ]);
});

// Collections the analysis knows only in part (AT check, 2026-10-06): a copy of
// a structure with keys it does not know may have them too; an entry of a map
// by a key it does not know may be the one asked; an array made of a collection
// it does not know is not empty.
test('open structures, maps by unknown keys and arrays of unknown collections: no false errors', () => {
  const src = ['Функция Копия(Имя) Экспорт',
    '  П = Новый Структура("А", 1);', '  П.Вставить(Имя, 2);',
    '  К = Новый Структура;',
    '  Для Каждого КЗ Из П Цикл', '    К.Вставить(КЗ.Ключ, КЗ.Значение);', '  КонецЦикла;',
    '  Возврат Строка(К.Б) + П["Б"];',
    'КонецФункции',
    'Функция Пароль(Владелец, Выборка) Экспорт',
    '  С = Новый Соответствие;',
    '  С.Вставить(Владелец, Новый Структура("Пароль"));',
    '  С.Вставить(Выборка.Владелец, Новый Структура("Пароль", "x"));',
    '  Возврат С[Владелец].Пароль;',
    'КонецФункции',
    'Функция Суммы(Т) Экспорт',
    '  М = Новый Массив(Новый ФиксированныйМассив(Т.ВыгрузитьКолонку("К")));',
    '  Если М.Количество() = 0 Тогда', '    Возврат Неопределено;', '  КонецЕсли;',
    '  Возврат М;',
    'КонецФункции',
    'Процедура Вызов(Т) Экспорт',
    '  Если Суммы(Т)[0] = 1 Тогда', '  КонецЕсли;',
    'КонецПроцедуры'].join('\n');
  const files = { 'Configuration.xml': '<Configuration/>', 'CommonModules/М/Ext/Module.bsl': src };
  const idx = new ConfigIndex({ extensions: [], read: (o, r) => (o ? null : files[r] ?? null), commonModules: () => ['М'] });
  const rel = 'CommonModules/М/Ext/Module.bsl';
  assert.deepEqual(checkModule(idx, { rel }).errors.map((e) => [e.line, e.message]), []);
  assert.match(evaluateAt(idx, { rel, line: 10, variable: 'Пароль' }).display, /^\?/);
});

// More of the AT check (2026-10-06): no false errors from a library stub, a
// value table whose columns the code names at run time, a variable a call in a
// loop or a call not followed may assign by reference, a row read by [Имя],
// ПараметрыПриложения, the properties of a platform object, a key the analysis
// does not know copied by ЗаполнитьЗначенияСвойств. A missing key is still found.
test('stubs, columns named at run time, by-reference writes not followed: no false errors', () => {
  const src = [
    'Функция Заглушка() Экспорт', 'КонецФункции',                                       // 1-2
    'Функция Задания() Экспорт', '  Возврат Заглушка().Количество();', 'КонецФункции',   // 3-5
    'Функция Колонки(Мета) Экспорт',                                                     // 6
    '  Т = Новый ТаблицаЗначений;',
    '  Для Каждого И Из Мета.Измерения Цикл Т.Колонки.Добавить(И.Имя); КонецЦикла;',
    '  С = Т.Добавить(); Т.Колонки.Количество();', '  Возврат Строка(С.ДатаНачала) + С["Сумма"];', 'КонецФункции', // 9-11
    'Процедура Отметить(Отказ) Экспорт', '  Отказ = Истина;', 'КонецПроцедуры',          // 12-14
    'Функция Обойти(Выборка) Экспорт',                                                     // 15
    '  Отказ = Ложь;', '  Пока Выборка.Следующий() Цикл', '    Отметить(Отказ);', '  КонецЦикла;',
    '  Если Отказ Тогда Возврат Неопределено; КонецЕсли;', '  Возврат Новый Структура("Т", 1);', 'КонецФункции', // 20-22
    'Процедура Вызов(Выборка, Форма) Экспорт',                                            // 23
    '  Х = Обойти(Выборка).Т;',
    '  Флаг = Неопределено;', '  Форма.Обработать(Флаг);', '  Если Флаг Тогда КонецЕсли;',
    '  Обор = ПараметрыПриложения.Получить("Оборудование");', '  Если Обор <> Неопределено Тогда Х = Обор.Список; КонецЕсли;',
    '  С = Новый Структура("Имя, Расширение");', '  ЗаполнитьЗначенияСвойств(С, Новый Файл("a.txt"));', '  Х = С.Имя + ".";',
    '  Д = Новый Структура("Вид", 1);', '  Если Д.Номер = 1 Тогда КонецЕсли;',            // 33-34: a real error
    'КонецПроцедуры'].join('\n');
  const files = { 'Configuration.xml': '<Configuration/>', 'CommonModules/М/Ext/Module.bsl': src };
  const idx = new ConfigIndex({ extensions: [], read: (o, r) => (o ? null : files[r] ?? null), commonModules: () => ['М'] });
  assert.deepEqual(checkModule(idx, { rel: 'CommonModules/М/Ext/Module.bsl' }).errors.map((e) => [e.line, e.message]),
    [[34, 'Поле объекта не обнаружено (Номер)']]);
});

// A new sample of AT (2026-10-06): Выполнить may assign what it reaches, a
// loop's later rounds read what its first one filled, Свойство with a key the
// analysis does not know gives back an unknown value. Real errors still found:
// НайтиПоЗначению of an array, a field of Новый Структура("Поле") used as an object.
// Four samples of real configurations (2026-12-30): an attribute of one type keeps no Неопределено.
test('an object attribute given Неопределено is its empty value; a composite one keeps it', () => {
  const attr = (name, types) => `<Attribute uuid="1"><Properties><Name>${name}</Name><Type>${types.map((t) => '<v8:Type>' + t + '</v8:Type>').join('')}</Type></Properties></Attribute>`;
  const src = ['Процедура А() Экспорт', '  Валюта = Неопределено;', '  Если Валюта.Пустая() Тогда КонецЕсли;', '  ЭтотОбъект.Валюта = Неопределено;', '  Если ЭтотОбъект.Валюта.Пустая() Тогда КонецЕсли;',
    '  Основание = Неопределено;', '  Если Основание.Пустая() Тогда КонецЕсли;', 'КонецПроцедуры',
    // Read before the method assigns it: the value the object holds, not an empty local variable.
    'Процедура Б() Экспорт', '  Если Валюта.Пустая() Тогда', '    Валюта = Справочники.Валюты.ПустаяСсылка();', '  КонецЕсли;', 'КонецПроцедуры'].join('\n');
  const rel = 'Documents/Д/Ext/ObjectModule.bsl';
  const files = { 'Configuration.xml': '<Configuration><ChildObjects><Document>Д</Document></ChildObjects></Configuration>', [rel]: src,
    'Documents/Д.xml': '<MetaDataObject><Document uuid="1"><Properties><Name>Д</Name></Properties><ChildObjects>' + attr('Валюта', ['cfg:CatalogRef.Валюты']) + attr('Основание', ['cfg:DocumentRef.Д', 'cfg:CatalogRef.Валюты']) + '</ChildObjects></Document></MetaDataObject>' };
  const idx = new ConfigIndex({ extensions: [], read: (o, r) => (o ? null : files[r] ?? null), commonModules: () => [] });
  assert.deepEqual(checkModule(idx, { rel }).errors.map((e) => e.line), [7]);
});

test('a value returned from a loop of unknown rounds is one of the results', () => {
  const src = ['Функция Настройки(Форма, Имя)', '  Для Каждого С Из Форма.Списки.НайтиСтроки(Имя) Цикл', '    Возврат С;', '  КонецЦикла;', '  Возврат Неопределено;', 'КонецФункции',
    'Процедура А(Форма, Элемент) Экспорт', '  Н = Настройки(Форма, Элемент.Имя);', '  Если Н.Скобки Тогда', '  КонецЕсли;', 'КонецПроцедуры'].join('\n');
  const files = { 'Configuration.xml': '<Configuration/>', 'CommonModules/М/Ext/Module.bsl': src };
  const idx = new ConfigIndex({ extensions: [], read: (o, r) => (o ? null : files[r] ?? null), commonModules: () => ['М'] });
  assert.deepEqual(checkModule(idx, { rel: 'CommonModules/М/Ext/Module.bsl' }).errors, []);
});

test('Выполнить, a structure filled on the first round, Свойство by an unknown key; real errors kept', () => {
  const src = [
    'Функция Вычислить(Алгоритм) Экспорт',                                     // 1
    '  Параметры = Новый Структура("Результат");',
    '  Выполнить Алгоритм;',
    '  Состав = Неопределено;', '  Выполнить("Состав = Алгоритм");',
    '  Возврат Параметры.Результат.Колонки.Количество() + Состав.Количество();',
    'КонецФункции',                                                            // 7
    'Процедура Движения(Выборка) Экспорт',                                      // 8
    '  Строка = Новый Структура("Регистратор, Количество");',
    '  Пока Выборка.Следующий() Цикл',
    '    Если Выборка.Порядок = 1 Тогда', '      ЗаполнитьЗначенияСвойств(Строка, Выборка);',
    '    ИначеЕсли Строка.Количество > 0 Тогда', '    КонецЕсли;',
    '  КонецЦикла;',
    'КонецПроцедуры',                                                           // 16
    'Процедура Разделы(Данные, Ключи) Экспорт',                                 // 17
    '  Для Каждого Э Из Ключи Цикл', '    Т = Неопределено;',
    '    Если Данные.Свойство(Э.Ключ, Т) Тогда Т.Колонки.Найти("Данные"); КонецЕсли;',
    '  КонецЦикла;',
    'КонецПроцедуры',                                                           // 22
    'Функция Операции() Экспорт', '  М = Новый Массив; М.Добавить(1);', '  Возврат М;', 'КонецФункции', // 23-26
    'Процедура Ошибки() Экспорт',                                               // 27
    '  Х = Операции().НайтиПоЗначению(1);',                                     // 28
    'КонецПроцедуры',
    'Процедура Ошибка2() Экспорт',                                              // 30
    '  П = Новый Структура("Доп");', '  П.Доп.Вставить("Отчет", 1);',           // 31-32
    'КонецПроцедуры'].join('\n');
  const files = { 'Configuration.xml': '<Configuration/>', 'CommonModules/М/Ext/Module.bsl': src };
  const idx = new ConfigIndex({ extensions: [], read: (o, r) => (o ? null : files[r] ?? null), commonModules: () => ['М'] });
  assert.deepEqual(checkModule(idx, { rel: 'CommonModules/М/Ext/Module.bsl' }).errors.map((e) => [e.line, e.message]), [
    [28, 'Метод объекта не обнаружен (НайтиПоЗначению)'],
    [32, 'Значение не является значением объектного типа (Вставить)'],
  ]);
});

// Code 1C 8.3.27 does not compile or run (toolkit, 2026-10-06): a member, an
// index or a call of what is not a name, a statement that is no call, a
// procedure called in an expression. The compile errors are parse errors with
// 1C's text (the method is not analysed, as 1C does not run the module).
test('compile errors of 1C: the postfix of Новый, of a literal, of brackets; a statement without a call', () => {
  const at = (code) => parseModule('Процедура П()\n' + code + '\nКонецПроцедуры', '', { lazy: false }).errors.map((e) => e.message);
  const cases = [
    ['Х = Строка(Новый ХранилищеЗначения(1).Получить());', "Ожидается символ ')'"],
    ['Х = Новый Структура().Количество();', 'Неопознанный оператор'],
    ['Х = (Новый Структура).Количество();', 'Неопознанный оператор'],
    ['Новый Массив().Добавить(1);', 'Неопознанный оператор'],
    ['Если Новый Структура().Количество() = 0 Тогда КонецЕсли;', "Ожидается ключевое слово 'Тогда' ('Then')"],
    ['Пока Новый Массив().Количество() > 0 Цикл КонецЦикла;', "Ожидается ключевое слово 'Цикл' ('Do')"],
    ['Для Инд = Новый Массив().Количество() По 1 Цикл КонецЦикла;', "Ожидается ключевое слово 'По' ('To')"],
    ['Для Каждого Эл Из Новый Массив().Количество() Цикл КонецЦикла;', "Ожидается ключевое слово 'Цикл' ('Do')"],
    ['Х = ?(Новый Массив().Количество() = 0, 1, 2);', "Ожидается символ ','"],
    ['А[Новый Массив().Количество()] = 1;', "Ожидается символ ']'"],
    ['Х = Строка(Новый Массив.Количество());', 'Тип не определен (Массив.Количество)'],
    ['Х = "абв".Длина;', 'Неопознанный оператор'],
    ['Х = (А).Количество();', 'Неопознанный оператор'],
    ['Х = А[0](1);', 'Неопознанный оператор'],
    ['Х = Строка(1)(2);', 'Неопознанный оператор'],
    ['Новый Массив();', 'Неопознанный оператор'],
    ['А.Б;', 'Неопознанный оператор'],
    ['А[0];', 'Неопознанный оператор'],
  ];
  for (const [code, message] of cases) assert.deepEqual(at(code), [message + ' at line 2'], code);
  // What 1C compiles.
  for (const code of ['Х = ?(Истина, 1, 2).А;', 'Х = А.Количество().А;', 'Х = А.Б().В[0].Г();', 'Х = Строка(Новый Структура);', 'Ждать А;', 'А.Б();'])
    assert.deepEqual(at(code), [], code);
});

test('a procedure called in an expression: of the global context and of the module at compile time, of an object at run time', () => {
  const src = [
    'Процедура Пр() Экспорт', 'КонецПроцедуры',                            // 1-2
    'Функция Ф() Экспорт', '  Возврат 1;', 'КонецФункции',                 // 3-5
    'Процедура Глобальная() Экспорт', '  Х = Сообщить("1");', 'КонецПроцедуры', // 6-8
    'Процедура Своя() Экспорт', '  Х = Пр() + Ф();', 'КонецПроцедуры',      // 9-11
    'Процедура Таблица() Экспорт',                                         // 12
    '  ТЗ = Новый ТаблицаЗначений; ТЗ.Колонки.Добавить("А"); ТЗ.Добавить(); ТЗ.Добавить();',
    '  Х = Строка(ТЗ.Сдвинуть(0, 1));',                                     // 14
    'КонецПроцедуры',
    'Процедура Текст() Экспорт',                                            // 16
    '  Т = Новый ТекстовыйДокумент;',
    '  Попытка Х = Т.ВставитьСтроку(1, "x"); Исключение КонецПопытки;',    // 18
    'КонецПроцедуры',
    'Процедура Массив(Режим) Экспорт',                                      // 20
    '  М = Новый Массив;',
    '  Если Режим Тогда Х = М.Добавить(1); КонецЕсли;',                     // 22
    'КонецПроцедуры',
    'Процедура Модуль() Экспорт', '  Х = ОМ.Пр();', 'КонецПроцедуры',       // 24-26
    'Процедура Верно() Экспорт',                                            // 27
    '  ТЗ = Новый ТаблицаЗначений; М = Новый Массив;',
    '  Х = ТЗ.Добавить(); Х = М.Количество() + ОМ.Ф() + Ф();',
    '  Сообщить(Строка(М.Количество()));', '  М.Добавить(1); Пр(); ОМ.Пр();',

    'КонецПроцедуры'].join('\n');
  const files = { 'Configuration.xml': '<Configuration><ChildObjects><CommonModule>М</CommonModule><CommonModule>ОМ</CommonModule></ChildObjects></Configuration>',
    'CommonModules/М/Ext/Module.bsl': src, 'CommonModules/ОМ/Ext/Module.bsl': src };
  const idx = new ConfigIndex({ extensions: [], read: (o, r) => (o ? null : files[r] ?? null), commonModules: () => ['М', 'ОМ'] });
  const report = checkModule(idx, { rel: 'CommonModules/М/Ext/Module.bsl' });
  assert.deepEqual(report.parseErrors.map((e) => [e.line, e.message]), [
    [6, 'Обращение к процедуре как к функции (Сообщить) at line 7'],
    [9, 'Обращение к процедуре как к функции (Пр) at line 10'],
  ]);
  assert.deepEqual(report.errors.map((e) => [e.line, e.message, e.conds.join(';'), e.handled]), [
    [14, 'Обращение к процедуре объекта как к функции (Сдвинуть)', '', false],
    [18, 'Обращение к процедуре объекта как к функции (ВставитьСтроку)', '', true],
    [22, 'Обращение к процедуре объекта как к функции (Добавить)', 'Режим', false],
    [25, 'Обращение к процедуре объекта как к функции (Пр)', '', false],
  ]);
});

test('a property of the form assigned further down is not an empty variable of the method', () => {
  const REL = 'CommonForms/Ф/Ext/Form/Module.bsl';
  const check = (code) => checkModule(new ConfigIndex({ extensions: [], commonModules: () => [], read: (owner, rel) => (owner ? null : {
    [REL]: code, 'CommonForms/Ф/Ext/Form.xml': '<Form xmlns="http://v8.1c.ru/8.3/xcf/logform"><Attributes/></Form>' }[rel] ?? null) }), { rel: REL }).errors.map((e) => [e.line, e.message]);
  assert.deepEqual(check('&НаКлиенте\nПроцедура Записать()\n\tЕсли Не Модифицированность Тогда\n\t\tВозврат;\n\tКонецЕсли;\n\tМодифицированность = Ложь;\nКонецПроцедуры'), []);
  // Параметры.Свойство of a parameter not declared: in the branch the variable holds what was passed.
  assert.deepEqual(check('&НаСервере\nПроцедура ПриСозданииНаСервере(Отказ, СтандартнаяОбработка)\n\tП = Неопределено;\n\tЕсли Параметры.Свойство("П", П) Тогда\n\t\tСообщить(П.Поле);\n\tКонецЕсли;\nКонецПроцедуры'), []);
  // A variable of the method is empty until it is assigned.
  assert.deepEqual(check('&НаКлиенте\nПроцедура Записать()\n\tЕсли Не Изменено Тогда\n\t\tВозврат;\n\tКонецЕсли;\n\tИзменено = Ложь;\nКонецПроцедуры'),
    [[3, 'Преобразование значения к типу Булево не может быть выполнено']]);
});

test('a property of a template\'s schema the analysis does not read is unknown, not empty', () => {
  const REL = 'DataProcessors/Д/Ext/ObjectModule.bsl';
  const files = { [REL]: 'Функция Ф()\n\tСхема = ПолучитьМакет("Схема");\n\tЭлементы = Схема.НаборыДанных.Найти("Н").Элементы;\n\tВозврат Элементы.Количество();\nКонецФункции',
    'DataProcessors/Д.xml': '<MetaDataObject><DataProcessor><Properties><Name>Д</Name></Properties><ChildObjects><Template>Схема</Template></ChildObjects></DataProcessor></MetaDataObject>',
    'DataProcessors/Д/Templates/Схема.xml': '<MetaDataObject><Template><Properties><Name>Схема</Name><TemplateType>DataCompositionSchema</TemplateType></Properties></Template></MetaDataObject>',
    'DataProcessors/Д/Templates/Схема/Ext/Template.xml': '<DataCompositionSchema xmlns="http://v8.1c.ru/8.1/data-composition-system/schema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dataSet xsi:type="DataSetUnion"><name>Н</name></dataSet></DataCompositionSchema>' };
  const index = new ConfigIndex({ extensions: [], commonModules: () => [], read: (owner, rel) => (owner ? null : files[rel] ?? null) });
  const name = evaluateAt(index, { rel: REL, line: 3, expression: 'Схема.НаборыДанных.Найти("Н")' });
  // «Вычислить значение» reads the whole schema; the check, which walks many methods, only its queries.
  assert.equal(name.display, 'НаборДанныхОбъединениеСхемыКомпоновкиДанных', JSON.stringify(name));
  assert.equal(evaluateAt(index, { rel: REL, line: 4, expression: 'Элементы.Количество()' }).display, '0');
  assert.deepEqual(checkModule(index, { rel: REL }).errors, []);
});

test('calls deeper than the limit: what they would have written is unknown, no errors of stale values', () => {
  const REL = 'CommonModules/М/Ext/Module.bsl';
  const chain = (name, last) => Array.from({ length: 8 }, (_, i) => `Процедура ${name}${i}(П)\n${i < 7 ? `${name}${i + 1}(П);` : last}\nКонецПроцедуры`).join('\n');
  const code = [chain('Массив', 'П.Добавить(1);'), chain('Структура', 'П.Вставить("Поле", 1);'), chain('Число', 'П = 5;'),
    'Функция Проверить() Экспорт\nА = Новый Массив;\nМассив0(А);\nС = Новый Структура;\nСтруктура0(С);\nЧ = 0;\nЧисло0(Ч);\nВозврат А[0] + С.Поле + 1 / Ч;\nКонецФункции'].join('\n');
  const index = () => new ConfigIndex({ extensions: [], commonModules: () => ['М'], read: (owner, rel) => (!owner && rel === REL ? code : null) });
  for (const budget of [null, { maxDepth: 5 }, { maxDepth: 2 }])
    assert.deepEqual(checkModule(index(), { rel: REL, methods: ['Проверить'], budget }).errors.map((e) => e.message), [], JSON.stringify(budget));
});

test('a full name of an object of a kind not followed is unknown, a wrong one is none', () => {
  const REL = 'CommonModules/М/Ext/Module.bsl';
  const code = 'Функция Ф()\n\tА = Метаданные.НайтиПоПолномуИмени("Подсистема.Продажи");\n\tБ = Метаданные.НайтиПоПолномуИмени("Нечто");\n\tВозврат 1;\nКонецФункции';
  const index = new ConfigIndex({ extensions: [], commonModules: () => ['М'], read: (owner, rel) => (!owner && rel === REL ? code : null) });
  assert.equal(evaluateAt(index, { rel: REL, line: 4, variable: 'А' }).kind, 'unknown');
  assert.equal(evaluateAt(index, { rel: REL, line: 4, variable: 'Б' }).kind, 'undef');
});
