// «Собрать запрос по коду» (2026-10-05): the text a variable holds at a line
// of a manager module; what the analysis cannot decide comes back as
// questions, the answers go in as conditions and calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfigIndex } from './config-index.mjs';
import { evaluateAt, evaluateVariants, moduleOf } from './query-from-code.mjs';
import { moduleLocation } from './browser-api.mjs';

const MODULE = [
  'Функция ТекстЗапроса(Отбор) Экспорт',              // 1
  '\tТекст = "ВЫБРАТЬ Т.Ссылка ИЗ Документ.Заказ КАК Т";', // 2
  '\tЕсли ПолучитьФункциональнуюОпцию("Склады") Тогда',   // 3
  '\t\tТекст = Текст + " ГДЕ Т.Склад = &Склад";',         // 4
  '\tКонецЕсли;',                                          // 5
  '\tЕсли Отбор Тогда',                                    // 6
  '\t\tТекст = СтрЗаменить(Текст, "Т.Ссылка", Поля.Список());', // 7
  '\tКонецЕсли;',                                          // 8
  '\tВозврат Текст;',                                      // 9
  'КонецФункции'].join('\n');
const FILES = {
  'Configuration.xml': '<Configuration><ChildObjects><Document>Заказ</Document><CommonModule>Поля</CommonModule></ChildObjects></Configuration>',
  'Documents/Заказ/Ext/ManagerModule.bsl': MODULE,
};
const index = () => new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : FILES[rel] ?? null), commonModules: () => ['Поля'] });
const at = (line, variable, mocks) => evaluateAt(index(), { rel: 'Documents/Заказ/Ext/ManagerModule.bsl', line, variable, mocks });
const FO = 'ПолучитьФункциональнуюОпцию("Склады")';

test('the variable at the cursor: known before the branches, a question after them', () => {
  const before = at(2, 'Текст');
  assert.deepEqual([before.kind, before.text], ['str', 'ВЫБРАТЬ Т.Ссылка ИЗ Документ.Заказ КАК Т']);
  const after = at(9, 'Текст');
  assert.equal(after.kind, 'unknown');
  assert.deepEqual(after.conditions, [FO, 'Отбор']);
});

test('answers decide the branches; a call the analysis cannot follow is an answer too', () => {
  const plain = at(9, 'Текст', { conditions: { [FO]: true, 'Отбор': false } });
  assert.equal(plain.text, 'ВЫБРАТЬ Т.Ссылка ИЗ Документ.Заказ КАК Т ГДЕ Т.Склад = &Склад');
  const asked = at(9, 'Текст', { conditions: { [FO]: false, 'Отбор': true } });
  assert.equal(asked.kind, 'unknown');
  assert.deepEqual(asked.values, ['Поля.Список()']);
  const answered = at(9, 'Текст', { conditions: { [FO]: false, 'Отбор': true }, values: { 'Поля.Список()': 'Т.Номер' } });
  assert.equal(answered.text, 'ВЫБРАТЬ Т.Номер ИЗ Документ.Заказ КАК Т');
  // The function's name or no word at the cursor: its result.
  assert.equal(at(1, 'ТекстЗапроса', { conditions: { [FO]: false, 'Отбор': false } }).text, 'ВЫБРАТЬ Т.Ссылка ИЗ Документ.Заказ КАК Т');
  assert.throws(() => at(11, 'Текст'), /не внутри процедуры/);
});

test('a module path: its dump root and its module', () => {
  assert.deepEqual(moduleLocation('E:/cf/Documents/Заказ/Ext/ManagerModule.bsl'), { root: 'E:/cf', rel: 'Documents/Заказ/Ext/ManagerModule.bsl' });
  assert.deepEqual(moduleLocation('E:/cf/Catalogs/Х/Forms/Ф/Ext/Form/Module.bsl'), { root: 'E:/cf', rel: 'Catalogs/Х/Forms/Ф/Ext/Form/Module.bsl' });
  // A command of an object: not a dump rooted at the object (then it is checked as code of no export).
  assert.deepEqual(moduleLocation('E:/cf/InformationRegisters/Р/Commands/К/Ext/CommandModule.bsl'), { root: 'E:/cf', rel: 'InformationRegisters/Р/Commands/К/Ext/CommandModule.bsl' });
  assert.equal(moduleLocation('E:/cf/Configuration.xml'), null);
  assert.equal(moduleOf(index(), 'Documents/Заказ/Ext/ManagerModule.bsl').kind, 'manager');
  assert.equal(moduleOf(index(), 'Documents/Заказ/Ext/CommandModule.bsl'), null);
});

const LOOPS = [
  'Функция ПоляЗапроса(Колонки, ТекстНачало) Экспорт',       // 1
  '\tТекст = "ВЫБРАТЬ" + Символы.ПС;',                       // 2
  '\tДля Каждого Колонка Из Колонки Цикл',                   // 3
  '\t\tТекст = Текст + Символы.Таб + "Т." + Колонка.Имя + "," + Символы.ПС;', // 4
  '\tКонецЦикла;',                                           // 5
  '\tТекст = Текст + Символы.Таб + "Т.Ссылка ИЗ " + ИмяТаблицы() + " КАК Т";', // 6
  '\tТекстНачало = ТекстНачало + " ГДЕ ИСТИНА";',            // 7
  '\tВозврат Текст;',                                        // 8
  'КонецФункции'].join('\n');
const loops = () => new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : { 'Configuration.xml': '<Configuration/>', 'Documents/Заказ/Ext/ManagerModule.bsl': LOOPS }[rel] ?? null), commonModules: () => [] });
const atLoops = (line, variable, values) => evaluateAt(loops(), { rel: 'Documents/Заказ/Ext/ManagerModule.bsl', line, variable, mocks: { values } });

test('a loop over a collection the analysis does not know: the rounds, then the element\'s values are questions', () => {
  const first = atLoops(8, 'Текст');
  const LOOP = 'Сколько раз выполняется цикл: Для каждого Колонка Из Колонки';
  // The body runs once under the loop's condition: its values are asked along.
  assert.deepEqual(first.values, [LOOP, 'Колонка.Имя', 'ИмяТаблицы()']);
  const done = atLoops(8, 'Текст', { [LOOP]: '1', 'ИмяТаблицы()': 'Документ.Заказ', 'Колонка.Имя': 'Номер' });
  assert.equal(done.text, 'ВЫБРАТЬ\n\tТ.Номер,\n\tТ.Ссылка ИЗ Документ.Заказ КАК Т');
});

test('a parameter adding to the text it is given: its value on entry is a question', () => {
  const asked = atLoops(8, 'ТекстНачало');
  assert.deepEqual(asked.values, ['Значение параметра на входе: ТекстНачало']);
  // The loop does not build this text: it is not asked (the slice, 2026-10-06).
  assert.ok(!asked.otherValues.includes('Сколько раз выполняется цикл: Для каждого Колонка Из Колонки'));
  assert.equal(atLoops(8, 'ТекстНачало', { 'Значение параметра на входе: ТекстНачало': 'ВЫБРАТЬ 1' }).text, 'ВЫБРАТЬ 1 ГДЕ ИСТИНА');
});

test('a function filling a parameter through Свойство(Ключ, Параметр) in a condition: the parameter is not left as it was', () => {
  const MAIN = ['Процедура Дополнить(Структура) Экспорт', '\tПерем П;', '\tЕсли Пакет.Требуется("Х", Структура, П) Тогда', '\t\tИмя = "А";',
    '\t\tЕсли П <> Неопределено И П.Свойство("Имя") Тогда', '\t\t\tИмя = П.Имя;', '\t\tКонецЕсли;', '\t\tТекст = "ВЫБРАТЬ " + Имя;', '\tКонецЕсли;', 'КонецПроцедуры'].join('\n');
  const LIB = ['Функция Требуется(Имя, Структура, Параметры = Неопределено) Экспорт', '\tДля Каждого Д Из СтрРазделить(Имя, ",") Цикл',
    '\t\tЕсли Структура.Свойство(Д, Параметры) Тогда', '\t\t\tВозврат Истина;', '\t\tКонецЕсли;', '\tКонецЦикла;', '\tВозврат Ложь;', 'КонецФункции'].join('\n');
  const files = { 'Configuration.xml': '<Configuration/>', 'Documents/Заказ/Ext/ManagerModule.bsl': MAIN, 'CommonModules/Пакет/Ext/Module.bsl': LIB };
  const idx = new ConfigIndex({ extensions: [], read: (o, rel) => (o ? null : files[rel] ?? null), commonModules: () => ['Пакет'] });
  const r = evaluateAt(idx, { rel: 'Documents/Заказ/Ext/ManagerModule.bsl', line: 9, variable: 'Текст' });
  assert.equal(r.kind, 'unknown', 'not «ВЫБРАТЬ А» as if П stayed Неопределено');
  assert.ok(r.conditions.includes('П <> Неопределено И П.Свойство("Имя")'));
});

test('a value that depends on an unanswered condition is not asked: the condition is', () => {
  const src = [
    'Функция ТекстСостояний() Экспорт',                               // 1
    '\tТекст = "ВЫБРАТЬ &Поле КАК Процент ИЗ Документ.Заказ КАК Т";',   // 2
    '\tПоле = ?(ПолучитьФункциональнуюОпцию("Склады"), "Т.А", "Т.Б");', // 3
    '\tТекст = СтрЗаменить(Текст, "&Поле", Поле);',                    // 4
    '\tВозврат Текст;',                                                // 5
    'КонецФункции'].join('\n');
  const files = { ...FILES, 'Documents/Заказ/Ext/ManagerModule.bsl': src };
  const idx = new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : files[rel] ?? null), commonModules: () => ['Поля'] });
  const run = (mocks) => evaluateAt(idx, { rel: 'Documents/Заказ/Ext/ManagerModule.bsl', line: 5, variable: 'Текст', mocks });
  const asked = run();
  assert.deepEqual([asked.conditions, asked.values, asked.otherValues], [[FO], [], []]);
  assert.equal(run({ conditions: { [FO]: false } }).text, 'ВЫБРАТЬ Т.Б КАК Процент ИЗ Документ.Заказ КАК Т');
});

test('a value answered Неопределено is an empty string in the text', () => {
  // The dialog's default answer of a value: «<пусто>» (Неопределено).
  const r = at(9, 'Текст', { conditions: { [FO]: false, 'Отбор': true }, values: { 'Поля.Список()': '<пусто>' } });
  assert.equal(r.text, 'ВЫБРАТЬ  ИЗ Документ.Заказ КАК Т');
});

// «Вычислить значение» (2026-10-06): any variable, expression or function result.
const CALC = [
  'Функция Сумма(Цена, Количество, СоСкидкой) Экспорт', // 1
  '\tИтог = Цена * Количество;',                           // 2
  '\tЕсли СоСкидкой Тогда',                                // 3
  '\t\tИтог = Итог - Поля.Скидка();',                      // 4
  '\tКонецЕсли;',                                          // 5
  '\tДвойной = Итог * 2;',                                 // 6
  '\tВозврат Итог;',                                       // 7
  'КонецФункции'].join('\n');
const calcIndex = () => {
  const files = { ...FILES, 'Documents/Заказ/Ext/ManagerModule.bsl': CALC };
  return new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : files[rel] ?? null), commonModules: () => ['Поля'] });
};
const calc = (job) => evaluateAt(calcIndex(), { rel: 'Documents/Заказ/Ext/ManagerModule.bsl', ...job });
const P = (name) => 'Значение параметра на входе: ' + name;

test('a function result: its parameters are numbers to give; the answers compute it', () => {
  const asked = calc({ line: 1, variable: 'Сумма' });
  assert.deepEqual(asked.conditions, ['СоСкидкой']);
  // A value of a branch not yet decided is asked along: the answer may need it.
  assert.deepEqual(asked.values, [P('Цена'), P('Количество'), 'Поля.Скидка()']);
  assert.deepEqual([asked.valueKinds[P('Цена')], asked.valueKinds[P('Количество')]], ['num', 'num']);
  const r = calc({ line: 1, variable: 'Сумма', mocks: { conditions: { 'СоСкидкой': true }, values: { [P('Цена')]: 10, [P('Количество')]: 3, 'Поля.Скидка()': 5 } } });
  assert.deepEqual([r.kind, r.display], ['num', '25']);
});

test('an expression of a line: its value where it is computed', () => {
  const r = calc({ line: 6, expression: 'Итог * 2', mocks: { conditions: { 'СоСкидкой': false }, values: { [P('Цена')]: 2.5, [P('Количество')]: 3 } } });
  assert.deepEqual([r.expression, r.display], ['Итог * 2', '15']);
  assert.throws(() => calc({ line: 6, expression: 'Нет(Такого)' }), /не найдено/);
});

// 2026-10-06: the cursor on Запрос.Текст left of «=» gave no value and asked
// every condition of the method; a known value asks nothing: the line's path is taken.
test('the target of an assignment: the value assigned; a known one asks no other branch', () => {
  const code = [
    'Функция Т(П, К) Экспорт',                                  // 1
    '\tЕсли П.Скидки Тогда',                                     // 2
    '\t\tСкидки = 1;',                                           // 3
    '\tКонецЕсли;',                                              // 4
    '\tЕсли К = 0 Тогда',                                        // 5
    '\t\tВозврат Неопределено;',                                 // 6
    '\tКонецЕсли;',                                              // 7
    '\tЗапрос = Новый Запрос;',                                  // 8
    '\tЗапрос.Текст = "ВЫБРАТЬ &Поле";',                         // 9
    '\tЗапрос.Текст = СтрЗаменить(Запрос.Текст, "&Поле", "1");', // 10
    '\tЕсли К = Поля.Список() Тогда',                            // 11
    '\t\tВозврат 1;',                                            // 12
    '\tКонецЕсли;',                                              // 13
    '\tВозврат Запрос.Выполнить();',                             // 14
    'КонецФункции'].join('\n');
  const files = { ...FILES, 'Documents/Заказ/Ext/ManagerModule.bsl': code };
  const index = new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : files[rel] ?? null), commonModules: () => ['Поля'] });
  const r = evaluateAt(index, { rel: 'Documents/Заказ/Ext/ManagerModule.bsl', line: 10, expression: 'Запрос.Текст' });
  assert.deepEqual([r.found, r.display], [true, 'ВЫБРАТЬ 1']);
  assert.deepEqual([r.conditions, r.otherConditions, r.values, r.otherValues], [[], [], [], []]);
  assert.deepEqual(r.reachedBy, [{ condition: 'К = 0', answer: false }]);
});

// A method computed alone (2026-10-06, a sweep over the Запрос.Текст lines of a
// real configuration).
const alone = (code, job, lib = 'Процедура Дополнить(Приемник, Источник) Экспорт\nКонецПроцедуры', rel = 'Documents/Заказ/Ext/ManagerModule.bsl') => {
  const files = { ...FILES, 'Documents/Заказ.xml': '<MetaDataObject><Document><Properties><Name>Заказ</Name></Properties></Document></MetaDataObject>',
    'CommonModules/Поля/Ext/Module.bsl': lib, [rel]: code.join('\n') };
  const idx = new ConfigIndex({ extensions: [], read: (owner, r) => (owner ? null : files[r] ?? null), commonModules: () => ['Поля'] });
  return evaluateAt(idx, { rel, ...job });
};
const LOOP = 'Сколько раз выполняется цикл: Для каждого Э Из П';

test('a value at a line: the branch it is in and the rounds of its loop are asked', () => {
  const inBranch = alone(['Функция Метод(П) Экспорт', '\tЕсли П.Ф Тогда', '\t\tТ = "А";', '\tКонецЕсли;', 'КонецФункции'], { line: 3, variable: 'Т' });
  assert.deepEqual([inBranch.display, inBranch.conditions, inBranch.reachedBy], ['А', [], [{ condition: 'П.Ф', answer: true }]]);
  const inLoop = alone(['Функция Метод(П) Экспорт', '\tЗапрос = Новый Запрос;', '\tЗапрос.Текст = "";', '\tДля Каждого Э Из П Цикл',
    '\t\tЗапрос.Текст = Запрос.Текст + "А";', '\tКонецЦикла;', 'КонецФункции'], { line: 5, expression: 'Запрос.Текст' });
  assert.deepEqual([inLoop.display, inLoop.values], ['А', [LOOP]]);
  // A known structure asks nothing either.
  const struct = alone(['Функция Метод(П) Экспорт', '\tЕсли П.Ф Тогда', '\t\tЛ = 1;', '\tКонецЕсли;', '\tС = Новый Структура("А", 1);', 'КонецФункции'], { line: 5, variable: 'С' });
  assert.deepEqual([struct.display, struct.conditions], ['{А: 1}', []]);
  // A literal on the left of a comparison (it failed the analysis).
  const literal = alone(['Функция Метод(П) Экспорт', '\tЕсли "А" = П Тогда', '\t\tТ = "А";', '\tКонецЕсли;', 'КонецФункции'], { line: 3, variable: 'Т' });
  assert.deepEqual([literal.display, literal.error], ['А', '']);
});

test('a module variable is set by the methods before; a key put by an unknown name may be the field read', () => {
  const object = alone(['Перем Режим;', 'Функция Метод() Экспорт', '\tЕсли Не Режим Тогда', '\t\tВозврат 0;', '\tКонецЕсли;', '\tТ = "А";', 'КонецФункции'],
    { line: 6, variable: 'Т' }, undefined, 'Documents/Заказ/Ext/ObjectModule.bsl');
  assert.deepEqual([object.found, object.display, object.error], [true, 'А', '']);
  // The module's body ran when the object was created: it sets the variable.
  const body = alone(['Перем Режим;', 'Функция Метод() Экспорт', '\tЕсли Не Режим Тогда', '\t\tТ = "Б";', '\tИначе', '\t\tТ = "В";', '\tКонецЕсли;', '\tВозврат Т;', 'КонецФункции', 'Режим = Ложь;'],
    { line: 8, variable: 'Т' }, undefined, 'Documents/Заказ/Ext/ObjectModule.bsl');
  assert.deepEqual([body.display, body.conditions], ['Б', []]);
  const keys = alone(['Функция Метод(П) Экспорт', '\tС = Новый Структура("А", "");', '\tДля Каждого Э Из П Цикл', '\t\tС.Вставить(Э.Ключ, Э.Значение);',
    '\tКонецЦикла;', '\tЕсли Не ЗначениеЗаполнено(С.А) Тогда', '\t\tВозврат 0;', '\tКонецЕсли;', '\tТ = "А";', 'КонецФункции'], { line: 9, variable: 'Т' });
  assert.deepEqual([keys.found, keys.display, keys.reachedBy], [true, 'А', [{ condition: 'Не ЗначениеЗаполнено(С.А)', answer: false }]]);
});

test('the slice: a branch that does not change the value is not asked, nor what a call asked itself met', () => {
  const lib = ['Функция Поле(П) Экспорт', '\tЕсли П.Внутри Тогда', '\t\tВозврат "А";', '\tКонецЕсли;', '\tВозврат "Б";', 'КонецФункции',
    'Процедура Дополнить(З, П) Экспорт', '\tЕсли П.Режим Тогда', '\t\tЗ.Текст = З.Текст + " Г";', '\tКонецЕсли;', 'КонецПроцедуры',
    'Процедура Проверить(З, П) Экспорт', '\tЕсли П.Проверка Тогда', '\t\tХ = З.Текст;', '\tКонецЕсли;', 'КонецПроцедуры'].join('\n');
  const r = alone(['Функция Метод(П) Экспорт',
    '\tЕсли П.Флаг Тогда',                      // 2: changes nothing the text needs
    '\t\tСчетчик = 1;',
    '\tКонецЕсли;',
    '\tЗапрос = Новый Запрос;',
    '\tЗапрос.Текст = "ВЫБРАТЬ " + Поля.Поле(П);', // 6: the call is asked, and П.Внутри deciding it
    '\tПоля.Дополнить(Запрос, П);',             // 7: a procedure changing it: П.Режим is asked
    '\tПоля.Проверить(Запрос, П);',             // 8: given it, only reads it: П.Проверка is not
    '\tЕсли П.Отбор Тогда',                     // 8: changes it
    '\t\tЗапрос.Текст = Запрос.Текст + " ГДЕ";',
    '\tКонецЕсли;',
    '\tТ = Запрос.Текст;',
    'КонецФункции'], { line: 12, variable: 'Т' }, lib);
  assert.equal(r.kind, 'unknown');
  assert.deepEqual(r.conditions, ['П.Отбор']);
  // The few conditions deciding the call asked are easier to answer than its value.
  assert.deepEqual(r.otherConditions, ['П.Внутри', 'П.Режим']);
  assert.ok(r.values.includes('Поля.Поле(П)'));
});

test('a parameter is taken from the calls of the method in its module', () => {
  const code = ['Функция Текст(Таблица, Отбор = Ложь)',
    '\tТ = "ВЫБРАТЬ * ИЗ " + Таблица;',
    '\tЕсли Отбор Тогда', '\t\tТ = Т + " ГДЕ ИСТИНА";', '\tКонецЕсли;',
    '\tВозврат Т;', 'КонецФункции',
    'Процедура Первый()', '\tИмя = "Справочник.Валюты";', '\tЗ = Текст(Имя);', 'КонецПроцедуры',
    'Процедура Второй()', '\tЗ = Текст("Справочник.Валюты", Ложь);', 'КонецПроцедуры'];
  const r = alone(code, { line: 6, variable: 'Т' });
  assert.deepEqual([r.display, r.values, r.conditions], ['ВЫБРАТЬ * ИЗ Справочник.Валюты', [], []]);
  assert.deepEqual(r.resolved.map((x) => [x.question, x.from]), [[P('Таблица'), 'Первый:10, Второй:13'], [P('Отбор'), 'Первый:10, Второй:13']]);
  // Calls with different values: the user picks one of them.
  const two = alone([...code.slice(0, 12), '\tЗ = Текст("Документ.Заказ");', 'КонецПроцедуры'], { line: 6, variable: 'Т' });
  assert.equal(two.kind, 'unknown');
  assert.deepEqual(two.paramSites[0].sites.map((x) => x.display), ['Справочник.Валюты', 'Документ.Заказ']);
  // The user picks the call: its value is taken.
  const picked = alone([...code.slice(0, 12), '\tЗ = Текст("Документ.Заказ");', 'КонецПроцедуры'], { line: 6, variable: 'Т', mocks: { sites: { [P('Таблица')]: 13 } } });
  assert.equal(picked.display, 'ВЫБРАТЬ * ИЗ Документ.Заказ');
  assert.deepEqual(picked.resolved.map((x) => [x.question, !!x.chosen]), [[P('Таблица'), true], [P('Отбор'), false]]);
  // An exported method is called from other modules too: its calls here are offered only.
  const exported = alone(['Функция Текст(Таблица, Отбор = Ложь) Экспорт', ...code.slice(1)], { line: 6, variable: 'Т' });
  assert.equal(exported.resolved, undefined);
  assert.deepEqual(exported.paramSites[0].sites.map((x) => [x.method, x.display]), [['Первый', 'Справочник.Валюты'], ['Второй', 'Справочник.Валюты']]);
});

test('a structure given to a call cut by the step budget: its fields are not known after it', () => {
  const heavy = ['Процедура Дополнить(Приемник, Источник) Экспорт', '\tДля Н = 1 По 40 Цикл', '\tДля М = 1 По 40 Цикл', '\tДля К = 1 По 40 Цикл', '\tДля Л = 1 По 40 Цикл',
    '\t\tХ = Н;', '\tКонецЦикла;', '\tКонецЦикла;', '\tКонецЦикла;', '\tКонецЦикла;', '\tПриемник.Вставить("А", "1");', 'КонецПроцедуры'].join('\n');
  const r = alone(['Функция Метод(П) Экспорт', '\tС = Новый Структура("А", "");', '\tПоля.Дополнить(С, П);', '\tЕсли Не ЗначениеЗаполнено(С.А) Тогда',
    '\t\tВозврат 0;', '\tКонецЕсли;', '\tТ = "А";', 'КонецФункции'], { line: 7, variable: 'Т' }, heavy);
  assert.deepEqual([r.found, r.display, r.reachedBy, r.error], [true, 'А', [{ condition: 'Не ЗначениеЗаполнено(С.А)', answer: false }], '']);
  assert.ok(r.notes.some((n) => /^budget: Поля\.дополнить/.test(n)));
});

test('variants: a run per answer set, a condition met on the way is Ложь', () => {
  const values = { [P('Цена')]: 10, [P('Количество')]: 3, 'Поля.Скидка()': 5 };
  const rows = evaluateVariants(calcIndex(), { rel: 'Documents/Заказ/Ext/ManagerModule.bsl', line: 7, variable: 'Итог',
    variants: [{ conditions: { 'СоСкидкой': true }, values }, { conditions: { 'СоСкидкой': false }, values }, { values }] });
  assert.deepEqual(rows.map((r) => r.display), ['25', '30', '30']);
});

test('the debugger: the questions a range of lines reads, every variable after it', () => {
  const asked = calc({ range: [2, 5] });
  assert.deepEqual(asked.conditions, ['СоСкидкой']);
  assert.deepEqual(asked.values, [P('Цена'), P('Количество'), 'Поля.Скидка()']);
  const r = calc({ range: [2, 5], mocks: { conditions: { 'СоСкидкой': true }, values: { [P('Цена')]: 10, [P('Количество')]: 3, 'Поля.Скидка()': 5 } } });
  const table = Object.fromEntries(r.variables.map((v) => [v.name, [v.display, v.changed]]));
  assert.deepEqual(table['Итог'], ['25', true]);
  assert.deepEqual(table['Цена'], ['10', false]);
  // A variable assigned after the range is not computed yet.
  assert.equal(table['Двойной'], undefined);
});

// AT МенеджерОбменаЧерезУниверсальныйФормат (2026-10-06): a Попытка over code
// that raises at each check kept a snapshot of every slot written since the
// Попытка per failure — memory grew with failures × slots and the worker died
// before the step budget. Failures stay apart up to a budget, the next ones join the last.
const raising = (n) => [
  'Функция ТекстЗапроса(Данные) Экспорт',
  '\tЗапрос = Новый Запрос;',
  '\tПопытка',
  '\t\tПоля = Новый Соответствие;',
  ...Array.from({ length: n }, (_, i) => '\t\tПоля.Вставить("П' + i + '", Данные.Получить(' + i + ')); Если Данные.Получить(' + i + ') = Неопределено Тогда ВызватьИсключение "Нет П' + i + '"; КонецЕсли;'),
  '\tИсключение',
  '\t\tОшибка = ОписаниеОшибки();',
  '\tКонецПопытки;',
  '\tЗапрос.Текст = "ВЫБРАТЬ 1";',
  '\tВозврат Ошибка;',
  'КонецФункции'];
const raisingAt = (n, job) => {
  const lines = raising(n);
  const files = {
    'Configuration.xml': '<Configuration><ChildObjects><Document>Заказ</Document></ChildObjects></Configuration>',
    'Documents/Заказ/Ext/ManagerModule.bsl': lines.join('\n'),
  };
  const ix = new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : files[rel] ?? null), commonModules: () => [] });
  const line = (text) => lines.findIndex((x) => x.includes(text)) + 1;
  return evaluateAt(ix, { rel: 'Documents/Заказ/Ext/ManagerModule.bsl', mocks: { conditions: {}, values: {} }, line: line(job.at), ...job });
};

test('a Попытка raising at each round keeps a bounded state; the guard stops a run that would not', () => {
  // 300 failures × up to 300 slots and an Исключение run for each: ~140 000
  // values kept before; now ~36 000.
  const r = raisingAt(300, { at: 'Запрос.Текст', expression: 'Запрос.Текст', maxKept: 100_000 });
  assert.equal(r.error, '');
  assert.deepEqual([r.kind, r.text], ['str', 'ВЫБРАТЬ 1']);
  const few = raisingAt(1, { at: 'ОписаниеОшибки', variable: 'Ошибка' });
  assert.match(few.text, /Нет П0/);
  // Over the limit: a readable error, not an out-of-memory worker.
  const stopped = raisingAt(300, { at: 'Запрос.Текст', expression: 'Запрос.Текст', maxKept: 500 });
  assert.match(stopped.error, /лимиту сохранённых значений \(500\)/);
  assert.equal(stopped.incomplete, true);
});

test('failures joined past the ones kept apart: different errors are not one ОписаниеОшибки()', () => {
  const checks = Array.from({ length: 70 }, (_, i) => '\t\tЕсли Данные.Получить(' + i + ') = Неопределено Тогда ВызватьИсключение "Нет ' + i + '"; КонецЕсли;');
  const files = {
    'Configuration.xml': '<Configuration><ChildObjects><Document>Заказ</Document></ChildObjects></Configuration>',
    'Documents/Заказ/Ext/ManagerModule.bsl': ['Функция Ошибка(Данные) Экспорт', '\tПопытка', ...checks, '\tИсключение', '\t\tТекст = ОписаниеОшибки();', '\tКонецПопытки;', '\tВозврат Текст;', 'КонецФункции'].join('\n'),
  };
  const ix = new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : files[rel] ?? null), commonModules: () => [] });
  const r = evaluateAt(ix, { rel: 'Documents/Заказ/Ext/ManagerModule.bsl', line: checks.length + 4, variable: 'Текст', mocks: { conditions: {}, values: {} } });
  assert.equal(r.found, true);
  assert.equal(r.kind, 'unknown');
  // One failure: its own text.
  const one = evaluateAt(ix, { rel: 'Documents/Заказ/Ext/ManagerModule.bsl', line: checks.length + 4, variable: 'Текст', mocks: { conditions: Object.fromEntries(checks.map((_, i) => ['Данные.Получить(' + i + ') = Неопределено', i === 3])), values: {} } });
  assert.match(one.text || '', /Нет 3/);
});

// 2026-10-06: «Вычислить» reopened the same questions: an answer led past the
// line (Возврат "" before it) and nothing said so; a condition that only
// decides whether the line is reached was asked; Тексты.Добавить(Текст) of an
// unknown Тексты made Текст unknown.
const GUARDED = [
  'Функция Т(Тексты, Регистры, Объект) Экспорт',   // 1
  '\tЕсли Не Поля.Нужна(Регистры) Тогда',           // 2
  '\t\tВозврат "";',                                // 3
  '\tКонецЕсли;',                                   // 4
  '\tЕсли Объект.Согласован Тогда',                 // 5
  '\t\tТекст = "ВЫБРАТЬ 1";',                       // 6
  '\tИначе',                                        // 7
  '\t\tВозврат "";',                                // 8
  '\tКонецЕсли;',                                   // 9
  '\tЕсли Объект.Новый Тогда',                      // 10
  '\t\tТекст = Текст + " ГДЕ Истина";',             // 11
  '\tКонецЕсли;',                                   // 12
  '\tТексты.Добавить(Текст, "Р");',                 // 13
  '\tВозврат Текст;',                               // 14
  'КонецФункции'].join('\n');
const guarded = (mocks) => {
  const files = { ...FILES, 'Documents/Заказ/Ext/ManagerModule.bsl': GUARDED };
  const ix = new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : files[rel] ?? null), commonModules: () => ['Поля'] });
  return evaluateAt(ix, { rel: 'Documents/Заказ/Ext/ManagerModule.bsl', line: 14, variable: 'Текст', mocks });
};
const NEED = 'Не Поля.Нужна(Регистры)';

test('the conditions the line is reached under are taken, not asked; answers leading past it are turned', () => {
  const first = guarded({ conditions: {}, values: {} });
  assert.deepEqual(first.conditions, ['Объект.Новый']);
  assert.deepEqual(first.reachedBy, [{ condition: NEED, answer: false }, { condition: 'Объект.Согласован', answer: true }]);
  const turned = guarded({ conditions: { [NEED]: true, 'Объект.Согласован': false, 'Объект.Новый': true }, values: {} });
  assert.equal(turned.found, true);
  assert.equal(turned.text, 'ВЫБРАТЬ 1 ГДЕ Истина');
  assert.deepEqual(turned.reachedBy.map((x) => x.condition).sort(), ['Объект.Согласован', NEED].sort());
});

// 2026-10-06, a sweep over the query texts of a real manager module: an array
// of texts a branch decides was asked as a value (an empty answer replaced the
// array it builds); a local read before its first assignment was unknown.
test('texts a condition decides: the array of them and their join are not asked; an unassigned local is Неопределено', () => {
  const joined = alone(['Функция Метод(Флаг) Экспорт', '\tТ = "ВЫБРАТЬ 1";', '\tЕсли Флаг Тогда', '\t\tТ = "ВЫБРАТЬ 2";', '\tКонецЕсли;',
    '\tТексты = Новый Массив;', '\tТексты.Добавить(Т);', '\tТексты.Добавить("ВЫБРАТЬ 3");', '\tТекст = СтрСоединить(Тексты, ";");', '\tВозврат Текст;', 'КонецФункции'], { line: 10, variable: 'Текст' });
  assert.deepEqual([joined.conditions, joined.values, joined.otherValues], [['Флаг'], [], []]);
  const given = alone(['Функция Метод(Флаг) Экспорт', '\tТ = "ВЫБРАТЬ 1";', '\tЕсли Флаг Тогда', '\t\tТ = "ВЫБРАТЬ 2";', '\tКонецЕсли;',
    '\tТексты = Новый Массив;', '\tТексты.Добавить(Т);', '\tТексты.Добавить("ВЫБРАТЬ 3");', '\tТекст = СтрСоединить(Тексты, ";");', '\tВозврат Текст;', 'КонецФункции'],
  { line: 10, variable: 'Текст', mocks: { conditions: { 'Флаг': true }, values: {} } });
  assert.equal(given.text, 'ВЫБРАТЬ 2;ВЫБРАТЬ 3');
  const local = alone(['Функция Метод(Флаг) Экспорт', '\tЕсли Флаг Тогда', '\t\tТ = "ВЫБРАТЬ 1";', '\tКонецЕсли;', '\tТ = СтрЗаменить(Т, "1", "2");', '\tВозврат Т;', 'КонецФункции'],
    { line: 6, variable: 'Т', mocks: { conditions: { 'Флаг': false }, values: {} } });
  assert.deepEqual([local.kind, local.text], ['str', '']);
});

// 2026-10-12, a common module: texts added to the array on the branches of a
// condition were joined from both branches (a text no run gives), and the
// condition was not asked, so «Все варианты» had nothing to vary.
test('texts added on the branches of a condition: their join is asked by it, each answer joins its branch', () => {
  const code = ['Функция Метод(Флаг) Экспорт', '\tТексты = Новый Массив;', '\tТексты.Добавить("ВЫБРАТЬ 1");', '\tЕсли Флаг Тогда',
    '\t\tТексты.Добавить("ВЫБРАТЬ 2");', '\tИначе', '\t\tТексты.Добавить("ВЫБРАТЬ 3");', '\t\tТексты.Добавить("ВЫБРАТЬ 4");', '\tКонецЕсли;',
    '\tТекст = СтрСоединить(Тексты, ";");', '\tВозврат Текст;', 'КонецФункции'];
  const asked = alone(code, { line: 11, variable: 'Текст' });
  assert.deepEqual([asked.kind, asked.conditions], ['unknown', ['Флаг']]);
  const by = (flag) => alone(code, { line: 11, variable: 'Текст', mocks: { conditions: { 'Флаг': flag }, values: {} } }).text;
  assert.deepEqual([by(true), by(false)], ['ВЫБРАТЬ 1;ВЫБРАТЬ 2', 'ВЫБРАТЬ 1;ВЫБРАТЬ 3;ВЫБРАТЬ 4']);
});

// 2026-10-06, a sweep over common modules: a value table column with a type
// took Неопределено as is (БСП compares an unset Тип column with Тип("Неопределено"));
// a known array was asked as a value; the rounds of a loop not known decided
// whether the line is reached.
test('a typed column takes the empty value of its type; a known array is not asked; an unknown loop is run to reach the line', () => {
  const column = alone(['Функция Метод() Экспорт', '\tТЗ = Новый ТаблицаЗначений;', '\tТЗ.Колонки.Добавить("Т", Новый ОписаниеТипов("Тип"));',
    '\tС = ТЗ.Добавить();', '\tС.Т = Неопределено;', '\tР = С.Т = Тип("Неопределено");', '\tВозврат Р;', 'КонецФункции'], { line: 6, variable: 'Р' });
  assert.equal(column.display, 'Истина');
  const array = alone(['Функция Метод(П) Экспорт', '\tЕсли П <> Неопределено Тогда', '\t\tП.Свойство("А", Поля);', '\tИначе', '\t\tПоля = Новый Массив;', '\tКонецЕсли;',
    '\tТекст = "ВЫБРАТЬ " + ?(Поля = Неопределено, "1", "2");', 'КонецФункции'], { line: 7, variable: 'Текст', mocks: { conditions: { 'П <> Неопределено': false }, values: {} } });
  assert.deepEqual([array.text, array.values], ['ВЫБРАТЬ 2', []]);
  const loop = alone(['Функция Метод(Типы) Экспорт', '\tЕсть = Ложь;', '\tДля Каждого Т Из Типы Цикл', '\t\tЕсть = Истина;', '\tКонецЦикла;',
    '\tЕсли Не Есть Тогда', '\t\tВозврат Неопределено;', '\tКонецЕсли;', '\tТекст = "ВЫБРАТЬ 1";', '\tВозврат Текст;', 'КонецФункции'], { line: 10, variable: 'Текст' });
  assert.deepEqual([loop.found, loop.text, loop.conditions], [true, 'ВЫБРАТЬ 1', []]);
});

// 2026-10-06: a line after an unconditional Возврат (a test written below it)
// gave «выполнение не доходит»; it is computed as if the run went on.
test('a line after a Возврат that always runs: computed as if reached, marked deadAfter', () => {
  const r = alone(['Функция Ф() Экспорт', '\tП = "А";', '\tВозврат П;', '\tИтог = Сумма(2, 3);', 'КонецФункции',
    'Функция Сумма(А, Б)', '\tР = 0;', '\tДля Сч = 1 По 100 Цикл', '\t\tР = Р + А + Б;', '\tКонецЦикла;', '\tВозврат Р;', 'КонецФункции'], { line: 4, variable: 'Итог' });
  assert.deepEqual([r.found, r.display, r.deadAfter], [true, '500', 3]);
  // A reachable line is not marked.
  assert.equal(alone(['Функция Ф() Экспорт', '\tП = "А";', '\tВозврат П;', 'КонецФункции'], { line: 2, variable: 'П' }).deadAfter, undefined);
});

test('a structure with a field set on two branches is not known: the branch is asked', () => {
  const code = ['Функция Описание(Запрос) Экспорт', '\tРезультат = Новый Структура;',
    '\tЕсли Проверить(Запрос) Тогда', '\t\tТекст = "ВЫБРАТЬ 1";', '\tИначе', '\t\tТекст = "ВЫБРАТЬ 2";', '\tКонецЕсли;',
    '\tРезультат.Вставить("Текст", Текст);', '\tРезультат.Вставить("Номер", 1);', '\tВозврат Результат;', 'КонецФункции'];
  const r = alone(code, { line: 10, variable: 'Результат' });
  assert.deepEqual([r.kind, r.partial, r.conditions], ['struct', true, ['Проверить(Запрос)']]);
  const answered = alone(code, { line: 10, variable: 'Результат', mocks: { conditions: { 'Проверить(Запрос)': false } } });
  assert.deepEqual([answered.partial, answered.display.includes('ВЫБРАТЬ 2')], [false, true]);
});

test('a one-word value of a system enumeration is its presentation in Строка and СтрЗаменить', () => {
  const r = alone(['Функция Т() Экспорт', '\tП = ТипЕдиницыИнтервалаВремениАнализаДанных.День;',
    '\tТекст = СтрЗаменить("НАЧАЛОПЕРИОДА(Т.Период, %П%)", "%П%", П) + " " + Строка(П);', '\tВозврат Текст;', 'КонецФункции'], { line: 4, variable: 'Текст' });
  assert.deepEqual([r.kind, r.text], ['str', 'НАЧАЛОПЕРИОДА(Т.Период, День) День']);
});

test('a comparison assigned to the variable is asked as a condition and its answer is the value', () => {
  const code = ['Функция Т() Экспорт', '\tОблагается = Поля.Режим() = Перечисления.Режимы.Полный;', '\tВозврат Облагается;', 'КонецФункции'];
  const r = alone(code, { line: 2, variable: 'Облагается' });
  assert.ok(r.conditions.includes('Поля.Режим() = Перечисления.Режимы.Полный'));
  const a = alone(code, { line: 2, variable: 'Облагается', mocks: { conditions: { 'Поля.Режим() = Перечисления.Режимы.Полный': true }, values: {} } });
  assert.deepEqual([a.kind, a.display], ['bool', 'Истина']);
});

test('a line of Исключение no error the analysis sees reaches is computed as after an unknown error', () => {
  const r = alone(['Функция Т() Экспорт', '\tПопытка', '\t\tХ = 1;', '\tИсключение', '\t\tТекст = "Ошибка: " + Строка(Х);', '\tКонецПопытки;', '\tВозврат Текст;', 'КонецФункции'], { line: 5, variable: 'Текст' });
  assert.deepEqual([r.found, r.kind, r.text], [true, 'str', 'Ошибка: 1']);
});

test('«А И Б» answered Истина answers its parts; «А ИЛИ Б» answered Ложь answers them Ложь', () => {
  const code = ['Функция Т(А, Б) Экспорт', '\tХ = 0;', '\tЕсли А И Б Тогда', '\t\tЕсли А Тогда', '\t\t\tХ = 1;', '\t\tКонецЕсли;', '\tКонецЕсли;',
    '\tЕсли НЕ (А ИЛИ Б) Тогда', '\t\tЕсли Б Тогда', '\t\t\tХ = 2;', '\t\tКонецЕсли;', '\tКонецЕсли;', '\tВозврат Х;', 'КонецФункции'];
  const yes = alone(code, { line: 13, variable: 'Х', mocks: { conditions: { 'А И Б': true, 'НЕ (А ИЛИ Б)': false }, values: {} } });
  assert.deepEqual([yes.kind, yes.display], ['num', '1']);
  const no = alone(code, { line: 13, variable: 'Х', mocks: { conditions: { 'А И Б': false, 'А ИЛИ Б': false }, values: {} } });
  assert.deepEqual([no.kind, no.display], ['num', '0']);
});

test('a variable of a called method is asked with the method\'s name and answered there only', () => {
  const lib = 'Функция Имя(П) Экспорт\n\tРезультат = Поля2.Сделать(П);\n\tВозврат "Имя: " + Результат;\nКонецФункции';
  const code = ['Функция Т(П) Экспорт', '\tРезультат = "свой";', '\tТекст = Поля.Имя(П) + Результат;', '\tВозврат Текст;', 'КонецФункции'];
  const a = alone(code, { line: 3, variable: 'Текст', mocks: { conditions: {}, values: { 'В Имя: Результат': 'Х', 'Значение параметра на входе: П': 1 } } }, lib);
  assert.equal(a.text, 'Имя: Хсвой');
  // The bare name answers no variable of another method.
  const b = alone(code, { line: 3, variable: 'Текст', mocks: { conditions: {}, values: { 'Результат': 'Х', 'Значение параметра на входе: П': 1 } } }, lib);
  assert.equal(b.kind, 'unknown');
});

// 2026-10-10: the remaining limitations of the UNF sweep.
test('a map key the analysis does not know, computed again on the next round, is not the one put', () => {
  const code = ['Функция Т(П) Экспорт', '\tС = Новый Соответствие;', '\tДля Каждого Э Из П Цикл', '\t\tК = Э.Ссылка;',
    '\t\tЕсли С.Получить(К) <> Неопределено Тогда', '\t\t\tВызватьИсключение "Уже есть";', '\t\tКонецЕсли;', '\t\tС.Вставить(К, Э);', '\tКонецЦикла;',
    '\tИтог = 1;', '\tВозврат Итог;', 'КонецФункции'];
  const r = alone(code, { line: 10, variable: 'Итог', mocks: { conditions: {}, values: { [LOOP]: 2 } } });
  assert.deepEqual([r.found, r.error || '', r.display], [true, '', '1']);
  // Two new identifiers are two keys.
  const u = alone(['Функция Т() Экспорт', '\tС = Новый Соответствие;', '\tС.Вставить(Новый УникальныйИдентификатор, 1);',
    '\tС.Вставить(Новый УникальныйИдентификатор, 2);', '\tИтог = С.Количество();', '\tВозврат Итог;', 'КонецФункции'], { line: 5, variable: 'Итог' });
  assert.equal(u.display, '2');
});

test('the header of a Пока loop is asked once: as its rounds, not as a condition too', () => {
  const code = ['Функция Т(Выборка) Экспорт', '\tХ = 0;', '\tПока Выборка.Следующий() Цикл', '\t\tХ = Х + 1;', '\tКонецЦикла;', '\tВозврат Х;', 'КонецФункции'];
  const key = 'Сколько раз выполняется цикл: Пока Выборка.Следующий()';
  const r = alone(code, { line: 6, variable: 'Х', mocks: { conditions: {}, values: {} } });
  assert.ok(r.values.includes(key) || r.otherValues.includes(key));
  assert.ok(!r.conditions.includes('Выборка.Следующий()'));
  // The rounds answered decide the loop whatever the condition was answered.
  const a = alone(code, { line: 6, variable: 'Х', mocks: { conditions: { 'Выборка.Следующий()': false }, values: { [key]: 2 } } });
  assert.equal(a.display, '2');
});

test('one wrong answer among right ones is turned alone', () => {
  const code = ['Функция Т(П) Экспорт', '\tЕ = Неопределено;', '\tЕсли П.А Тогда', '\t\tЕ = 1;', '\tКонецЕсли;', '\tЕсли П.Б Тогда',
    '\t\tЕсли Е <> Неопределено Тогда', '\t\t\tХ = Е;', '\t\tКонецЕсли;', '\tКонецЕсли;', 'КонецФункции'];
  const r = alone(code, { line: 8, variable: 'Х', mocks: { conditions: { 'П.А': false, 'П.Б': true }, values: {} } });
  assert.deepEqual([r.found, r.display, r.reachedBy], [true, '1', [{ condition: 'П.А', answer: true }]]);
});

test('a line reached on a later round of its loop only: the loop gets a round more', () => {
  const code = ['Функция Т(П) Экспорт', '\tРодитель = Неопределено;', '\tДля Каждого Э Из П Цикл', '\t\tЕсли Родитель <> Неопределено Тогда',
    '\t\t\tХ = 1;', '\t\tКонецЕсли;', '\t\tРодитель = Э;', '\tКонецЦикла;', 'КонецФункции'];
  const r = alone(code, { line: 5, variable: 'Х', mocks: { conditions: {}, values: { [LOOP]: 1 } } });
  assert.deepEqual([r.found, r.display, r.raisedLoops], [true, '1', { [LOOP]: 2 }]);
});

test('a heavy call near the end of the budget is cut by itself, the method goes on', () => {
  const lib = 'Функция Тяжелая() Экспорт\n\tР = 0;\n\tДля Сч = 1 По 100000 Цикл\n\t\tР = Р + 1;\n\tКонецЦикла;\n\tВозврат Р;\nКонецФункции';
  const code = ['Функция Т() Экспорт', '\tА = Поля.Тяжелая();', '\tБ = Поля.Тяжелая();', '\tИтог = "готово";', '\tВозврат Итог;', 'КонецФункции'];
  const r = alone(code, { line: 4, variable: 'Итог', budget: { maxSteps: 60_000, callSteps: 1_000_000, nestedCallSteps: 1_000_000, pureSteps: 1_000_000 } }, lib);
  assert.deepEqual([r.found, r.error || '', r.display], [true, '', 'готово']);
});

test('the conditions of the branches the line is written in are answered before the run and told as reachedBy', () => {
  const code = ['Функция Т(П) Экспорт', '\tХ = 0;', '\tЕсли П.А Тогда', '\t\tХ = 1;', '\tИначеЕсли П.Б Тогда', '\t\tЕсли П.В Тогда', '\t\t\tУ = Х + 2;', '\t\tКонецЕсли;', '\tКонецЕсли;', 'КонецФункции'];
  const r = alone(code, { line: 7, variable: 'У', mocks: { conditions: {}, values: {} } });
  assert.deepEqual([r.found, r.display, r.conditions], [true, '2', []]);
  assert.deepEqual(r.reachedBy.map((x) => x.condition + '=' + x.answer).sort(), ['П.А=false', 'П.Б=true', 'П.В=true']);
});
