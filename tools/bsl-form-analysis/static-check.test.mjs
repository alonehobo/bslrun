// The static check of a module (2026-10-09): names, metadata, members of
// values whose type the code shows, the parameters of calls; a call goes one
// step, a value of an unknown type is not checked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfigIndex } from './config-index.mjs';
import { staticCheck, staticErrorLine } from './static-check.mjs';
import { mountExternal, externalRel, externalBinding, extensionBinding, projectBinding, chooseDatabase, selectsByBranch, mountLoose, wrapFragment, pickLines, LOOSE_REL } from './external-module.mjs';
import { analyzeForm, discover, formVariants } from './browser-api.mjs';

const CATALOG = `<MetaDataObject><Catalog uuid="1"><Properties><Name>Товары</Name><CodeLength>9</CodeLength><DescriptionLength>25</DescriptionLength></Properties>
<ChildObjects>
<Attribute uuid="2"><Properties><Name>Артикул</Name><Type><v8:Type>xs:string</v8:Type></Type></Properties></Attribute>
<Attribute uuid="3"><Properties><Name>Производитель</Name><Type><v8:Type>cfg:CatalogRef.Контрагенты</v8:Type></Type></Properties></Attribute>
<TabularSection uuid="4"><Properties><Name>Штрихкоды</Name></Properties><ChildObjects>
<Attribute uuid="5"><Properties><Name>Штрихкод</Name><Type><v8:Type>xs:string</v8:Type></Type></Properties></Attribute>
</ChildObjects></TabularSection>
</ChildObjects></Catalog></MetaDataObject>`;
const PARTNERS = `<MetaDataObject><Catalog uuid="6"><Properties><Name>Контрагенты</Name><CodeLength>9</CodeLength><DescriptionLength>25</DescriptionLength></Properties>
<ChildObjects><Attribute uuid="7"><Properties><Name>ИНН</Name><Type><v8:Type>xs:string</v8:Type></Type></Properties></Attribute></ChildObjects></Catalog></MetaDataObject>`;
const ENUM = `<MetaDataObject><Enum uuid="8"><Properties><Name>Статусы</Name></Properties><ChildObjects>
<EnumValue uuid="9"><Properties><Name>Новый</Name></Properties></EnumValue><EnumValue uuid="10"><Properties><Name>Закрыт</Name></Properties></EnumValue>
</ChildObjects></Enum></MetaDataObject>`;
const FORM = `<Form><ChildItems><InputField name="Артикул" id="1"/><Button name="Записать" id="2"/></ChildItems>
<Attributes><Attribute name="Объект" id="1"><Type><v8:Type>cfg:CatalogObject.Товары</v8:Type></Type><MainAttribute>true</MainAttribute></Attribute>
<Attribute name="Остаток" id="2"><Type><v8:Type>xs:decimal</v8:Type></Type></Attribute></Attributes></Form>`;
const cm = (flags) => '<MetaDataObject><CommonModule><Properties>' + Object.entries(flags).map(([k, v]) => '<' + k + '>' + v + '</' + k + '>').join('') + '</Properties></CommonModule></MetaDataObject>';

function index(files) {
  const all = {
    'Configuration.xml': '<Configuration><ChildObjects><Catalog>Товары</Catalog><Catalog>Контрагенты</Catalog><Enum>Статусы</Enum>'
      + '<CommonModule>Общий</CommonModule><CommonModule>ОбщийКлиент</CommonModule></ChildObjects></Configuration>',
    'Catalogs/Товары.xml': CATALOG,
    'Catalogs/Контрагенты.xml': PARTNERS,
    'Enums/Статусы.xml': ENUM,
    'Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form.xml': FORM,
    'CommonModules/Общий.xml': cm({ Server: 'true', ServerCall: 'false', ClientManagedApplication: 'false' }),
    'CommonModules/ОбщийКлиент.xml': cm({ Server: 'false', ClientManagedApplication: 'true' }),
    'CommonModules/Общий/Ext/Module.bsl': 'Функция Цена(Товар, Дата = Неопределено) Экспорт\n\tВозврат 0;\nКонецФункции\n\nПроцедура Скрытая()\nКонецПроцедуры\n',
    'CommonModules/ОбщийКлиент/Ext/Module.bsl': 'Процедура Показать() Экспорт\nКонецПроцедуры\n',
    'Catalogs/Товары/Ext/ManagerModule.bsl': 'Функция Новый(Артикул) Экспорт\n\tВозврат Неопределено;\nКонецФункции\n\nПроцедура Своя()\nКонецПроцедуры\n',
    'Catalogs/Товары/Ext/ObjectModule.bsl': 'Процедура Пересчитать() Экспорт\nКонецПроцедуры\n',
    ...files,
  };
  return new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : all[rel] ?? null), commonModules: () => ['Общий', 'ОбщийКлиент'] });
}
const check = (rel, text, files = {}) => staticCheck(index({ [rel]: text, ...files }), { rel }).errors.map((e) => [e.line, e.message, e.kind, e.source]);

test('Date accepts only its documented one, three or six parameter forms', () => {
  const expressions = ['Дата("20260101")', 'Дата(2026, 1, 1)', 'Date(2026, 1, 1, 0, 0, 0)', 'Дата(2026, 1)', 'Дата(2026, 1, 1, 0)', 'Дата(2026, 1, 1, 0, 0)'];
  const errors = check('CommonModules/Общий/Ext/Module.bsl', 'Процедура Проверка()\n' + expressions.map(e => ' А = ' + e + ';').join('\n') + '\nКонецПроцедуры');
  assert.deepEqual(errors.map(e => e[0]), [5, 6, 7]);
  assert.ok(errors.every(e => e[2] === 'compile' && /допустимо 1, 3, 6/.test(e[1])));
});

test('names: a variable nobody declares, a procedure nobody has, the parameters of a call of the module', () => {
  const src = [
    'Процедура А(Знач П1, П2 = 0) Экспорт',  // 1
    '\tИтог = П1 + Неизвестная;',            // 2
    '\tБ(1, 2);',                            // 3
    '\tА();',                                // 4
    '\tНетТакой(1);',                        // 5
    '\tСообщить(Итог);',                     // 6
    '\tСообщить();',                         // 7
    '\tДля Каждого Х Из Новый Массив Цикл',  // 8
    '\t\tИтог = Итог + Х;',                  // 9
    '\tКонецЦикла;',                         // 10
    '\tОписание = Новый Структура("А", ЭтотОбъект);', // 11: ЭтотОбъект of a common module is a name
    'КонецПроцедуры',                        // 12
    'Процедура Б(Х)',                        // 13
    'КонецПроцедуры'].join('\n');
  assert.deepEqual(check('CommonModules/Общий/Ext/Module.bsl', src), [
    [2, 'Переменная не определена (Неизвестная)', 'compile', 'config'],
    [3, 'Слишком много фактических параметров (Б)', 'compile', 'config'],
    [4, 'Недостаточно фактических параметров (А)', 'compile', 'config'],
    [5, 'Процедура или функция с указанным именем не определена (НетТакой)', 'compile', 'config'],
    [7, 'Недостаточно фактических параметров (Сообщить)', 'compile', 'platform'],
  ]);
});

test('metadata: objects, attributes, tabular sections, references followed by their types', () => {
  const src = [
    'Процедура П() Экспорт',                                         // 1
    '\tТовар = Справочники.Товары.СоздатьЭлемент();',               // 2
    '\tТовар.Артикул = "1";',                                        // 3
    '\tТовар.Артикл = "1";',                                         // 4
    '\tИНН = Товар.Производитель.ИНН;',                              // 5
    '\tКПП = Товар.Производитель.КПП;',                              // 6
    '\tДля Каждого Стр Из Товар.Штрихкоды Цикл',                     // 7
    '\t\tКод = Стр.Штрихкод + Стр.Штрихкодд;',                       // 8
    '\tКонецЦикла;',                                                 // 9
    '\tТовар.Записать();',                                           // 10
    '\tТовар.Пересчитать();',                                        // 11
    '\tТовар.Записатьь();',                                          // 12
    '\tНет = Справочники.Товарры;',                                  // 13
    '\tСсылка = Справочники.Товары.Новый("1");',                     // 14
    '\tСправочники.Товары.Своя();',                                  // 15
    '\tСтатус = Перечисления.Статусы.Закрыт;',                       // 16
    '\tСтатус = Перечисления.Статусы.Открыт;',                       // 17
    '\tСтрока = Товар.Штрихкоды.Добавить();',                        // 18
    '\tСтрока.Штрихкод = "2";',                                      // 19
    'КонецПроцедуры'].join('\n');
  assert.deepEqual(check('CommonModules/Общий/Ext/Module.bsl', src), [
    [4, 'Поле объекта не обнаружено (Артикл)', 'runtime', 'config'],
    [6, 'Поле объекта не обнаружено (КПП)', 'runtime', 'config'],
    [8, 'Поле объекта не обнаружено (Штрихкодд)', 'runtime', 'config'],
    // Neither the syntax helper nor the object's module has it; the helper is not a whole list.
    [12, 'Метод объекта не обнаружен (Записатьь)', 'runtime', 'platform'],
    [13, 'Поле объекта не обнаружено (Товарры)', 'runtime', 'config'],
    [15, 'Метод объекта не обнаружен (Своя)', 'runtime', 'config'],
    [17, 'Поле объекта не обнаружено (Открыт)', 'runtime', 'config'],
  ]);
});

test('common modules: an exported method, its parameters; the client does not see a server module', () => {
  const src = [
    'Процедура П() Экспорт',          // 1
    '\tЦ = Общий.Цена(1);',           // 2
    '\tЦ = Общий.Цена(1, 2, 3);',     // 3
    '\tОбщий.Скрытая();',             // 4
    '\tОбщий.Нет();',                 // 5
    '\tОбщийКлиент.Показать();',      // 6
    'КонецПроцедуры'].join('\n');
  assert.deepEqual(check('CommonModules/ОбщийКлиент/Ext/Module.bsl', src + '\nПроцедура Показать() Экспорт\nКонецПроцедуры'), [
    [2, 'Переменная не определена (Общий)', 'compile', 'config'],
    [3, 'Переменная не определена (Общий)', 'compile', 'config'],
    [4, 'Переменная не определена (Общий)', 'compile', 'config'],
    [5, 'Переменная не определена (Общий)', 'compile', 'config'],
  ]);
  const server = src.replace('\tОбщийКлиент.Показать();', '');
  assert.deepEqual(check('Catalogs/Товары/Ext/ObjectModule.bsl', server), [
    [3, 'Слишком много фактических параметров (Цена)', 'runtime', 'config'],
    [4, 'Метод объекта не обнаружен (Скрытая)', 'runtime', 'config'],
    [5, 'Метод объекта не обнаружен (Нет)', 'runtime', 'config'],
  ]);
});

test('a form: its attributes and items, the directives of its methods', () => {
  const src = [
    '&НаКлиенте',                             // 1
    'Процедура ПриОткрытии(Отказ)',           // 2
    '\tЭлементы.Артикул.Видимость = Ложь;',   // 3
    '\tЭлементы.Артикл.Видимость = Ложь;',    // 4
    '\tЭлементы.Артикул.Видимостъ = Ложь;',   // 5
    '\tОбъект.Артикул = "1";',                // 6
    '\tОбъект.Артикл = "1";',                 // 7
    '\tОстаток = 1;',                         // 8
    '\tНаСервере();',                         // 9
    '\tБезКонтекста();',                      // 10
    '\tЗакрыть();',                           // 11
    'КонецПроцедуры',                         // 12
    '&НаСервере',                             // 13
    'Процедура НаСервере()',                  // 14
    '\tПриОткрытии(Ложь);',                   // 15
    '\tТ = НайтиПоСсылкам(Новый Массив);',    // 16
    'КонецПроцедуры',                         // 17
    '&НаСервереБезКонтекста',                 // 18
    'Процедура БезКонтекста()',               // 19
    '\tОстаток = Объект.Артикул;',            // 20
    'КонецПроцедуры',                         // 21
    '&НаКлиенте',                             // 22
    'Процедура Клиент()',                     // 23
    '\tТ = НайтиПоСсылкам(Новый Массив);',    // 24
    'КонецПроцедуры'].join('\n');
  assert.deepEqual(check('Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form/Module.bsl', src), [
    // An item not in Form.xml: the code of a library may add it.
    [4, 'Поле объекта не обнаружено (Артикл)', 'runtime', 'form'],
    [5, 'Поле объекта не обнаружено (Видимостъ)', 'runtime', 'platform'],
    [7, 'Поле объекта не обнаружено (Артикл)', 'runtime', 'config'],
    [15, 'Процедура или функция с указанным именем не определена (ПриОткрытии)', 'context', 'config'],
    // Остаток, the form's attribute, is a local variable there nobody reads: the attribute is never set.
    [20, 'Свойство или реквизит формы недоступен в методе без контекста (Остаток): присваивается локальной переменной', 'context', 'config'],
    [20, 'Переменная не определена (Объект)', 'context', 'config'],
    // Where a global method works is the syntax helper's word.
    [24, 'Процедура или функция с указанным именем не определена (НайтиПоСсылкам)', 'context', 'platform'],
  ]);
});

test('no error where the type is not known: a parameter, a structure, a value given to a call', () => {
  const src = [
    'Процедура П(Параметр) Экспорт',                 // 1
    '\tА = Параметр.Что.Угодно();',                  // 2
    '\tС = Новый Структура("Ключ", 1);',             // 3
    '\tК = С.Ключ + С.Другой;',                      // 4
    '\tТовар = Справочники.Товары.СоздатьЭлемент();', // 5
    '\tЗаполнить(Товар);',                           // 6
    '\tТовар.ЧтоУгодно = 1;',                        // 7
    '\tЗапрос = Новый Запрос;',                      // 8
    '\tВыборка = Запрос.Выполнить().Выбрать();',     // 9
    '\tПока Выборка.Следующий() Цикл',               // 10
    '\t\tК = Выборка.ЛюбоеПоле;',                    // 11
    '\tКонецЦикла;',                                 // 12
    '\tЗапрос.Выполнитьь();',                        // 13
    'КонецПроцедуры',                                // 14
    'Процедура Заполнить(Объект)',                   // 15
    'КонецПроцедуры'].join('\n');
  assert.deepEqual(check('CommonModules/Общий/Ext/Module.bsl', src), [
    [13, 'Метод объекта не обнаружен (Выполнитьь)', 'runtime', 'platform'],
  ]);
});

test('an assignment to a name of the system: a global property for reading, ЭтотОбъект, a read-only member', () => {
  const src = [
    'Процедура П(Ссылка) Экспорт',                      // 1
    '\tМетаданные = 1;',                                // 2
    '\tЭтотОбъект = Неопределено;',                     // 3
    '\tОбщий = 1;',                                     // 4
    '\tВидСравнения = 2;',                              // 5
    '\tРабочаяДата = ТекущаяДата();',                   // 6
    '\tТовар = Справочники.Товары.СоздатьЭлемент();',   // 7
    '\tТовар.Ссылка = Неопределено;',                   // 8
    '\tТовар.Артикул = "1";',                           // 9
    '\tСсылка = Неопределено;',                         // 10
    '\tНайденный = Справочники.Товары.НайтиПоКоду("1");', // 11
    '\tНайденный.Артикул = "2";',                       // 12
    'КонецПроцедуры'].join('\n');
  assert.deepEqual(check('Catalogs/Товары/Ext/ManagerModule.bsl', src + '\nФункция Новый(А) Экспорт\nКонецФункции'), [
    [2, 'Поле объекта недоступно для записи (Метаданные)', 'runtime', 'config'],
    [3, 'Поле объекта недоступно для записи (ЭтотОбъект)', 'runtime', 'config'],
    [4, 'Поле объекта недоступно для записи (Общий)', 'runtime', 'config'],
    // Measured in 1C:Enterprise (tools/bsl-platform-assign.json): ВидСравнения has a global name.
    [5, 'Поле объекта недоступно для записи (ВидСравнения)', 'runtime', 'config'],
    [8, 'Поле объекта недоступно для записи (Ссылка)', 'runtime', 'platform'],
    [12, 'Поле объекта недоступно для записи (Артикул)', 'runtime', 'config'],
  ]);
  const form = ['&НаКлиенте', 'Процедура П()', '\tЭлементы = 1;', '\tОбъект.Артикул = "1";', '\tОстаток = 2;', 'КонецПроцедуры'].join('\n');
  assert.deepEqual(check('Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form/Module.bsl', form), [
    [3, 'Поле объекта недоступно для записи (Элементы)', 'runtime', 'config'],
  ]);
});

// The form's main attribute holds the form's data object: an assignment to it compiles and fails when it
// runs (1C:Enterprise 8.3.27, an external data processor's form, 2026-12-23): «Ошибка при установке значения
// атрибута контекста (Объект) … Нельзя изменять поле, содержащее объект данных формы». A Перем or a
// parameter of that name is a variable of the method.
test('an assignment to the form\'s main attribute', () => {
  const form = ['&НаКлиенте', 'Процедура П()', '\tОбъект = Неопределено;', '\tОстаток = 2;', 'КонецПроцедуры',
    '&НаСервере', 'Процедура С()', '\tПерем Объект;', '\tОбъект = 1;', 'КонецПроцедуры',
    '&НаКлиенте', 'Процедура Р(Объект)', '\tОбъект = 1;', 'КонецПроцедуры'].join('\n');
  assert.deepEqual(check('Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form/Module.bsl', form), [
    [3, 'Нельзя изменять поле, содержащее объект данных формы (Объект)', 'runtime', 'config'],
  ]);
});

// Checked against the Designer's /CheckModules (8.3.27, syntax-compare/): the texts and lines are its.
test('the language and the extended check of the Designer: loops, returns, declarations, Метаданные, ЭтаФорма', () => {
  const src = [
    'Процедура П() Экспорт',                              // 1
    '\tПеррем = 1;',                                       // 2
    '\tПрервать;',                                         // 3
    '\tПерем А;',                                          // 4
    '\tПерем А;',                                          // 5
    '\tВозврат 1;',                                        // 6
    '\tИмя = Метаданные.Справочники.Товары.Имя;',          // 7
    '\tНет = Метаданные.Справочники.НетТакого;',           // 8
    '\tДля Сч = 1 По 2 Цикл Прервать; КонецЦикла;',        // 9
    'КонецПроцедуры',                                      // 10
    'Процедура П() Экспорт',                               // 11
    'КонецПроцедуры'].join('\n');
  assert.deepEqual(check('CommonModules/Общий/Ext/Module.bsl', src), [
    [3, 'Оператор Прервать (Break) может употребляться только внутри цикла', 'compile', 'config'],
    // Перем after the statements of the method.
    [4, 'Объявление локальных переменных (Перем) должно предшествовать операторам метода', 'compile', 'config'],
    [5, 'Объявление локальных переменных (Перем) должно предшествовать операторам метода', 'compile', 'config'],
    [5, 'Переменная с указанным именем уже определена (А)', 'compile', 'config'],
    [6, 'Процедура не может возвращать значение', 'compile', 'config'],
    [8, 'Поле объекта не обнаружено (НетТакого)', 'runtime', 'config'],
    [11, 'Процедура или функция с указанным именем уже определена (П)', 'compile', 'config'],
  ]);
  const form = ['&НаКлиенте', 'Процедура К()', '\tЭтаФорма.Своя();', '\tЭтаФорма.НетМетода();', 'КонецПроцедуры',
    '&НаСервере', 'Процедура Своя()', 'КонецПроцедуры'].join('\n');
  assert.deepEqual(check('Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form/Module.bsl', form), [
    [4, 'Метод объекта не обнаружен (НетМетода)', 'runtime', 'platform'],
  ]);
});

// An enumeration of the metadata's properties only (ТипМакета) has no global name: the run makes a
// variable of it; Метаданные on the client is no name of the system either (1C:Enterprise 8.3.27).
test('an assignment to a name the run lets be: an enumeration without a global name, a server name on the client', () => {
  const src = ['Процедура П() Экспорт', '\tТипМакета = Неопределено;', '\tРежимСовместимости = 1;', '\tМетаданные = 1;', '\tКодировкаТекста = 1;', 'КонецПроцедуры'].join('\n');
  assert.deepEqual(check('CommonModules/ОбщийКлиент/Ext/Module.bsl', src), [
    [5, 'Поле объекта недоступно для записи (КодировкаТекста)', 'runtime', 'config'],
  ]);
});

// The projects' src run (2026-10-09): Запрос.ТекстПакета is a miss, the syntax helper's «Только чтение» of
// ОтображениеСостояния.ДополнительныйРежимОтображения is no error (the БСП writes it), an external data
// processor made by ВнешниеОбработки.Создать has the methods of its module.
test('members of platform types: a miss, a read-only of the helper, an external data processor', () => {
  const src = [
    'Процедура П() Экспорт',                                                                 // 1
    '\tЗапрос = Новый Запрос;',                                                              // 2
    '\tЗапрос.ТекстПакета = "";',                                                            // 3
    '\tОбработка = ВнешниеОбработки.Создать("Х");',                                          // 4
    '\tОбработка.Посчитать(1);',                                                             // 5
    '\tТаблица = Новый ТаблицаЗначений;',                                                    // 6
    '\tТаблица.Колонки = Неопределено;',                                                     // 7: a part of its owner
    '\tРасширение = РасширенияКонфигурации.Создать();',                                      // 8
    '\tРасширение.ЗащитаОтОпасныхДействий = Новый ОписаниеЗащитыОтОпасныхДействий;',         // 9: made to be assigned
    '\tЧтение = Новый ЧтениеXML;',                                                           // 10
    '\tЧтение.Имя = "";',                                                                    // 11: measured read-only
    '\tПисьмо = Новый ИнтернетПочтовоеСообщение;',                                           // 12
    '\tПисьмо.Организация = "";',                                                            // 13: measured writable
    'КонецПроцедуры'].join('\n');
  assert.deepEqual(check('CommonModules/Общий/Ext/Module.bsl', src), [
    [3, 'Поле объекта не обнаружено (ТекстПакета)', 'runtime', 'platform'],
    [7, 'Поле объекта недоступно для записи (Колонки)', 'runtime', 'platform'],
    [11, 'Поле объекта недоступно для записи (Имя)', 'runtime', 'platform'],
  ]);
  const form = ['&НаКлиенте', 'Процедура П()',
    '\tЭлементы.Отчет.ОтображениеСостояния.ДополнительныйРежимОтображения = ДополнительныйРежимОтображения.НеИспользовать;',
    'КонецПроцедуры'].join('\n');
  const report = { 'Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form.xml': FORM.replace('<Button ', '<SpreadSheetDocumentField name="Отчет" id="3"/><Button ') };
  assert.deepEqual(check('Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form/Module.bsl', form, report), []);
});

// A name not found comes with the close names of the place it was looked up in: the platform type's,
// the metadata object's, the common module's exports, the form's items, the module's own names.
test('suggestions: the names close to a miss, where it was looked up', () => {
  const src = [
    'Процедура П() Экспорт',                                 // 1
    '\tТаблица = Новый ТаблицаЗначений;',                   // 2
    '\tТаблица.Колонкки.Добавить("А");',                    // 3: Колонки
    '\tТаблица.Добавть();',                                  // 4: Добавить
    '\tДругой = Справочники.Товар.СоздатьЭлемент();',       // 5: Товары
    '\tТовар = Справочники.Товары.СоздатьЭлемент();',       // 6
    '\tТовар.Артикл = "";',                                  // 7: Артикул
    '\tОбщий.Цене(1);',                                      // 8: Цена
    '\tА = Таблиц;',                                         // 9: Таблица
    '\tСообщитъ("");',                                       // 10: Сообщить
    '\tТовар.Запись();',                                     // 11: Записать
    '\tТаблица.Columns.Add("Б");',                           // 12: no Latin alike — Колонки is not offered
    'КонецПроцедуры'].join('\n');
  const rel = 'Catalogs/Контрагенты/Ext/ManagerModule.bsl';
  const errors = staticCheck(index({ [rel]: src }), { rel }).errors;
  const at = (line) => (errors.find((e) => e.line === line) || {}).suggest;
  assert.deepEqual(at(3), ['Колонки']);
  assert.equal(at(4)[0], 'Добавить');
  assert.deepEqual(at(5), ['Товары']);
  assert.deepEqual(at(7), ['Артикул']);
  assert.deepEqual(at(8), ['Цена']);
  assert.equal(at(9)[0], 'Таблица');
  assert.equal(at(10)[0], 'Сообщить');
  assert.equal(at(11)[0], 'Записать');
  assert.match(staticErrorLine(errors.find((e) => e.line === 3)), /Поле объекта не обнаружено \(Колонкки\) — при выполнении; возможно: Колонки/);
});

// A Попытка body may fail on purpose or by a typo: its run-time errors are marked guarded, not hidden;
// its compile errors and the Исключение block are as usual.
test('a Попытка body: run-time errors guarded, compile errors and the Исключение block as usual', () => {
  const src = [
    'Процедура П() Экспорт',               // 1
    '\tЗапрос = Новый Запрос;',            // 2
    '\tПопытка',                           // 3
    '\t\tЗапрос.ТекстПакета = "";',        // 4: caught
    '\t\tНеизвестная = Неопределенная;',   // 5: does not compile
    '\tИсключение',                        // 6
    '\t\tЗапрос.ТекстПакета = "";',        // 7
    '\tКонецПопытки;',                     // 8
    'КонецПроцедуры'].join('\n');
  const errors = staticCheck(index({ 'CommonModules/Общий/Ext/Module.bsl': src }), { rel: 'CommonModules/Общий/Ext/Module.bsl' }).errors;
  assert.deepEqual(errors.map((e) => [e.line, e.kind, !!e.guarded, e.certain, e.context]), [
    [4, 'runtime', true, false, ['синтакс-помощник', 'попытка']],
    [5, 'compile', false, true, []],
    [7, 'runtime', false, false, ['синтакс-помощник']],
  ]);
  assert.match(staticErrorLine(errors[0]), /при выполнении \[зависит от контекста: синтакс-помощник, попытка\]$/);
});

test('an external data processor: mounted as a processor of the bound configuration, without one its names are open', () => {
  const ext = {
    'Отчет.xml': '<MetaDataObject><ExternalDataProcessor uuid="1"><Properties><Name>Отчет</Name></Properties><ChildObjects>'
      + '<Attribute uuid="2"><Properties><Name>Период</Name><Type><v8:Type>xs:dateTime</v8:Type></Type></Properties></Attribute>'
      + '</ChildObjects></ExternalDataProcessor></MetaDataObject>',
    'Отчет/Ext/ObjectModule.bsl': [
      'Процедура П() Экспорт',                              // 1
      '\tЭтотОбъект.Период = ТекущаяДата();',              // 2
      '\tЭтотОбъект.НетТакого = 1;',                       // 3
      '\tТовар = Справочники.Товары.СоздатьЭлемент();',    // 4
      '\tТовар.Цвет = 1;',                                 // 5
      '\tОбщий.Цена(1);',                                  // 6
      '\tИмя = ЭтотОбъект.ИспользуемоеИмяФайла;',          // 7: ВнешняяОбработка's
      'КонецПроцедуры'].join('\n'),
  };
  const rel = externalRel('processor', 'Отчет', 'Ext/ObjectModule.bsl');
  assert.equal(rel, 'DataProcessors/Отчет/Ext/ObjectModule.bsl');
  const base = index({});
  const over = (source) => mountExternal(Object.assign(Object.create(source), {
    read: (owner, r) => (owner === '#ext' ? ext[r] ?? null : source.read(owner, r)),
  }), { name: 'Отчет', kind: 'processor' });
  const bound = staticCheck(new ConfigIndex(over(base.source)), { rel }).errors.map((e) => [e.line, e.message]);
  assert.deepEqual(bound, [[3, 'Поле объекта не обнаружено (НетТакого)'], [5, 'Поле объекта не обнаружено (Цвет)']]);
  const none = { extensions: [], read: () => null, commonModules: () => [] };
  const open = staticCheck(new ConfigIndex(over(none)), { rel, openGlobals: true }).errors.map((e) => [e.line, e.message]);
  assert.deepEqual(open, [[3, 'Поле объекта не обнаружено (НетТакого)']]);
});

// Without a bound configuration (2026-10-11): a call nobody declares may be a global common module's
// method — a warning (certain false, context «без базы», 2026-12-23: a helper left out of a module passed
// unnoticed); a name read as an operand or condition on the server can be no name of the
// base (a common module fails there in any base, the server sees no application module's variables).
test('an external object without its base: an undefined variable of an operand on the server, no call or member', () => {
  const ext = {
    'Обр.xml': '<MetaDataObject><ExternalDataProcessor uuid="1"><Properties><Name>Обр</Name></Properties><ChildObjects>'
      + '<Attribute uuid="2"><Properties><Name>Сумма</Name><Type><v8:Type>xs:decimal</v8:Type></Type></Properties></Attribute>'
      + '</ChildObjects></ExternalDataProcessor></MetaDataObject>',
    'Обр/Ext/ObjectModule.bsl': [
      'Перем Модульная;',                                   // 1
      'Процедура П(Парам) Экспорт',                         // 2
      '\tНетПроцедуры(1);',                                 // 3: may be a global module's: a warning
      '\tА = НеОпределена + 1;',                            // 4: reported
      '\tЕсли Флаг Тогда КонецЕсли;',                       // 5: reported
      '\tМ = ОбщийМодуль;',                                 // 6: may be a common module
      '\tОбщегоНазначения.Сообщить(А);',                    // 7: a common module of the base
      '\tДля Каждого Э Из Парам Цикл Б = Э + Сумма + Модульная + Парам; КонецЦикла;', // 8
      '\tВ = 1; Г = В * 2;',                                // 9: assigned before
      '\tВыполнить("Д = 1");',                              // 10: a string is not read
      '\tЖ = -Минус;',                                      // 11: reported
      'КонецПроцедуры'].join('\n'),
  };
  const none = { extensions: [], read: () => null, commonModules: () => [] };
  const src = mountExternal(Object.assign(Object.create(none), { read: (owner, r) => (owner === '#ext' ? ext[r] ?? null : null) }), { name: 'Обр', kind: 'processor' });
  const rel = externalRel('processor', 'Обр', 'Ext/ObjectModule.bsl');
  const errors = staticCheck(new ConfigIndex(src), { rel, openGlobals: true }).errors;
  assert.deepEqual(errors.map((e) => [e.line, e.message, e.certain]), [
    [3, 'Процедура или функция с указанным именем не определена (НетПроцедуры)', false],
    [4, 'Переменная не определена (НеОпределена)', true],
    [5, 'Переменная не определена (Флаг)', true],
    [11, 'Переменная не определена (Минус)', true],
  ]);
  assert.deepEqual(errors[0].context, ['без базы']);
  // A client method of a form may read an exported variable of the base's application module.
  const formExt = { ...ext, 'Обр/Forms/Ф/Ext/Form.xml': '<Form><Attributes/></Form>', 'Обр/Forms/Ф/Ext/Form/Module.bsl': [
    '&НаКлиенте', 'Процедура К()', '\tА = ГлобальнаяКлиента + 1;', 'КонецПроцедуры',
    '&НаСервере', 'Процедура С()', '\tА = НетНаСервере + 1;', 'КонецПроцедуры'].join('\n') };
  const fsrc = mountExternal(Object.assign(Object.create(none), { read: (owner, r) => (owner === '#ext' ? formExt[r] ?? null : null) }), { name: 'Обр', kind: 'processor' });
  const ferr = staticCheck(new ConfigIndex(fsrc), { rel: externalRel('processor', 'Обр', 'Forms/Ф/Ext/Form/Module.bsl'), openGlobals: true }).errors;
  assert.deepEqual(ferr.map((e) => [e.line, e.message]), [[7, 'Переменная не определена (НетНаСервере)']]);
});

// Query texts assigned whole more than once (2026-10-11): each literal is a text the query takes; a text
// read back (З.Текст = З.Текст + …) stays a part. A syntax error is the text's own, not the base's.
test('query texts assigned whole twice, a continued literal, a text read back', () => {
  const rel = 'Catalogs/Товары/Ext/ManagerModule.bsl';
  const src = [
    'Процедура П() Экспорт',                      // 1
    '\tЗапрос = Новый Запрос;',                   // 2
    '\tЗапрос.Текст = "ВЫБРАТЬ 1 КАК А ГДЕ ,";',  // 3
    '\tЗапрос.Текст = "ВЫБРАТЬ',                  // 4
    '\t|\t1 КАК А',                               // 5
    '\t|ГДЕ ,";',                                 // 6
    '\tЗ2 = Новый Запрос;',                       // 7
    '\tЗ2.Текст = "ВЫБРАТЬ 1 КАК А ГДЕ";',        // 8: completed below
    '\tЗ2.Текст = З2.Текст + " ИСТИНА";',         // 9
    'КонецПроцедуры',
  ].join('\n');
  assert.deepEqual(check(rel, src).filter((e) => /запрос/i.test(e[1])).map((e) => [e[0], e[1]]), [
    [3, 'Ошибка в тексте запроса: Ожидается выражение. Получено «,»'],
    [6, 'Ошибка в тексте запроса: Ожидается выражение. Получено «,»'],
  ]);
  // A fragment checked against a base: the syntax error is certain.
  const loose = mountLoose(index({}).source);
  const frag = wrapFragment('З = Новый Запрос("ВЫБРАТЬ ИЗ ГДЕ ,, Т.Нет КАК");');
  const idx = new ConfigIndex(Object.assign(Object.create(loose), { read: (o, r) => (o === '' && r === LOOSE_REL ? frag.text : loose.read(o, r)) }));
  const e = staticCheck(idx, { rel: LOOSE_REL }).errors.find((x) => /запрос/.test(x.message));
  assert.equal(e.certain, true);
});

test('the binding of an external object as the host finds it: the registry, .v8-project.json, a base outside', () => {
  const files = new Set(['P/.v8-project.json', 'P/B/src/cf/Configuration.xml', 'P/R/src/cf/Configuration.xml', 'R/src/cf/Configuration.xml']);
  const json = { selectedDatabase: 'b', databases: [{ id: 'b', baseRoot: 'B' }, { id: 'x', baseRoot: 'B', configSrc: '..\\R\\src\\cf' }] };
  const io = (registry, descriptor = json) => ({ exists: (p) => files.has(p), readText: () => JSON.stringify(descriptor), registryBase: () => registry });
  assert.deepEqual(externalBinding('P/src/epf', io(null)), { projectRoot: 'P', root: 'P/B/src/cf' });
  assert.deepEqual(externalBinding('P/src/epf', io('R')), { projectRoot: 'P', root: 'R/src/cf' });
  // configSrc outside baseRoot (P/B/../R/src/cf): the host binds nothing.
  assert.equal(externalBinding('P/src/epf', io(null, { ...json, selectedDatabase: 'x' })).root, null);
  assert.equal(externalBinding('Q/src/epf', io(null)).root, null);
  // <X>/src/epf/<N> beside <X>/src/cf: that configuration's, whatever is bound (BesideMainConfiguration).
  files.add('P/src/cf/Configuration.xml');
  assert.deepEqual(externalBinding('P/src/epf/Обработка', io('R')), { projectRoot: 'P', root: 'P/src/cf' });
  assert.deepEqual(externalBinding('P/src/epf/tools/12/45/Обработка', io('R')), { projectRoot: 'P', root: 'P/src/cf' });
  assert.deepEqual(externalBinding('P/src/erf/Отчет', io(null)), { projectRoot: 'P', root: 'P/src/cf' });
});

test('a branch with a base of its own binds it before selectedDatabase; patterns after exact names', () => {
  const files = new Set(['P/.v8-project.json', 'P/.git', 'P/.git/HEAD', 'P/D/src/cf/Configuration.xml', 'P/X/src/cf/Configuration.xml', 'P/F/src/cf/Configuration.xml']);
  const json = { selectedDatabase: 'dev', databases: [
    { id: 'dev', baseRoot: 'D' }, { id: 'x', baseRoot: 'X', branches: ['feature/x'] }, { id: 'f', baseRoot: 'F', branches: ['feature/*'] }] };
  let head = 'ref: refs/heads/feature/x\n';
  const io = { exists: (p) => files.has(p), readText: (p) => (p === 'P/.git/HEAD' ? head : JSON.stringify(json)), registryBase: () => null };
  assert.equal(projectBinding('P/src/epf', io).root, 'P/X/src/cf');
  head = 'ref: refs/heads/feature/y\n';
  assert.equal(projectBinding('P/src/epf', io).root, 'P/F/src/cf');
  head = 'ref: refs/heads/main\n';
  assert.equal(projectBinding('P/src/epf', io).root, 'P/D/src/cf');
  head = '0123456789abcdef\n';   // detached HEAD: no branch
  assert.equal(projectBinding('P/src/epf', io).root, 'P/D/src/cf');
  // A worktree's .git file names the gitdir holding HEAD (a relative one from its folder).
  files.delete('P/.git/HEAD');
  const wt = { ...io, readText: (p) => (p === 'P/.git' ? 'gitdir: G/wt\n' : p === 'P/G/wt/HEAD' ? 'ref: refs/heads/feature/x\n' : JSON.stringify(json)) };
  assert.equal(projectBinding('P/src/epf', wt).root, 'P/X/src/cf');
  // Two exact names for one branch: none chosen, as the host refuses.
  assert.equal(chooseDatabase({ databases: [{ id: 'a', branches: ['b'] }, { id: 'c', branches: ['b'] }] }, 'b'), null);
  assert.equal(chooseDatabase({ default: 'A', databases: [{ id: 'a' }] }, null).id, 'a');
  // databaseSelection: "manual" keeps selectedDatabase on a mapped branch, "branch" needs no branches yet.
  const mapped = [{ id: 'dev' }, { id: 'x', branches: ['feature/x'] }];
  assert.equal(chooseDatabase({ selectedDatabase: 'dev', databases: mapped }, 'feature/x').id, 'x');
  assert.equal(chooseDatabase({ databaseSelection: 'manual', selectedDatabase: 'dev', databases: mapped }, 'feature/x').id, 'dev');
  assert.equal(chooseDatabase({ databaseSelection: 'manual', databases: mapped }, 'feature/x'), null);
  assert.equal(chooseDatabase({ databaseSelection: 'Branch', selectedDatabase: 'dev', databases: [{ id: 'dev' }, { id: 'x' }] }, 'feature/x').id, 'dev');
  assert.deepEqual([{ databaseSelection: 'branch', databases: [{ id: 'a' }] }, { databaseSelection: 'manual', databases: mapped },
    { databases: mapped }, { databases: [{ id: 'a', branches: [] }] }, { databaseSelection: 'other', databases: mapped }].map(selectsByBranch),
  [true, false, true, false, true]);
});

test('the binding of a task\'s external object: the base folder of «Базы 1С» it lies in', () => {
  const files = new Set(['E/Base/dbsettings.be', 'E/Base/src/cf/Configuration.xml', 'E/Old/Old.be', 'E/Old/src/cf/Configuration.xml']);
  const io = (registry, extra = {}) => ({ exists: (p) => files.has(p), readText: () => '{}', registryBase: () => registry, ...extra });
  const task = 'E/Base/tasks/FR.1_Отчёт';
  assert.deepEqual(projectBinding(task + '/src', io(null)), { projectRoot: task, registry: false, base: 'E/Base', root: 'E/Base/src/cf', baseFile: 'E/Base/dbsettings.be' });
  assert.deepEqual(externalBinding(task + '/src', io(null)), { projectRoot: task, root: 'E/Base/src/cf' });
  // <folder name>.be of an old base; any *.be when the io lists a folder.
  assert.equal(projectBinding('E/Old/tasks/T/src', io(null)).baseFile, 'E/Old/Old.be');
  assert.equal(projectBinding('E/Any/tasks/T/src', io(null, { baseFileIn: (d) => (d === 'E/Any' ? 'E/Any/x.be' : null) })).base, 'E/Any');
  // The registry's base wins; a .v8-project.json that binds none falls back to the base folder.
  assert.deepEqual(externalBinding(task + '/src', io('R')), { projectRoot: task, root: null });
  files.add(task + '/.v8-project.json');
  assert.deepEqual(externalBinding(task + '/src', io(null)), { projectRoot: task, root: 'E/Base/src/cf' });
  assert.equal(projectBinding('Q/src', io(null)).root, null);
});

test('the base of an extension as the host finds it: beside, the registry, .v8-project.json outside the project', () => {
  const files = new Set(['P/.v8-project.json', 'E/AT/src/cf/Configuration.xml', 'R/src/cf/Configuration.xml', 'E/R/src/cf/Configuration.xml']);
  const json = { selectedDatabase: 'AT', databases: [{ id: 'AT', baseRoot: 'E:\\AT', configSrc: 'src\\cf' }, { id: 'out', baseRoot: 'E:\\AT', configSrc: '..\\R\\src\\cf' }] };
  const io = (registry, descriptor = json) => ({ exists: (p) => files.has(p.replace(/\\/g, '/').replace(/^E:/, 'E')), readText: () => JSON.stringify(descriptor), registryBase: () => registry });
  // P/src/cfe/Ext, .v8-project.json in P: baseRoot + configSrc, outside P.
  assert.deepEqual(extensionBinding('P/src/cfe/Ext', io(null)), { projectRoot: 'P', root: 'E:/AT/src/cf' });
  // The registry's base wins over .v8-project.json.
  assert.deepEqual(extensionBinding('P/src/cfe/Ext', io('R')), { projectRoot: 'P', root: 'R/src/cf' });
  // configSrc outside baseRoot: nothing bound.
  assert.equal(extensionBinding('P/src/cfe/Ext', io(null, { ...json, selectedDatabase: 'out' })).root, null);
  // <X>/src/cf beside <X>/src/cfe/<N>: that configuration's, whatever is bound.
  files.add('P/src/cf/Configuration.xml');
  assert.deepEqual(extensionBinding('P/src/cfe/Ext', io('R')), { projectRoot: 'P', root: 'P/src/cf' });
});

test('an extension without its base: analysed alone, the names of the base open, the reason given', async () => {
  const ext = '<MetaDataObject><Configuration><Properties><ConfigurationExtensionPurpose>Customization</ConfigurationExtensionPurpose></Properties>'
    + '<ChildObjects><CommonModule>ИИА_Общий</CommonModule><Catalog>ИИА_Подключения</Catalog></ChildObjects></Configuration></MetaDataObject>';
  const base = '<MetaDataObject><Configuration><ChildObjects><CommonModule>ОбщегоНазначения</CommonModule></ChildObjects></Configuration></MetaDataObject>';
  const files = { 'P/src/cfe/Ext/Configuration.xml': ext };
  const io = (bases) => ({
    readBytes: async (p) => (files[p] == null ? null : new TextEncoder().encode(files[p])),
    baseConfigurations: async () => bases,
  });
  const decode = (b) => new TextDecoder().decode(b);
  const formPath = 'P/src/cfe/Ext/Catalogs/ИИА_Подключения/Forms/ФормаЭлемента/Ext/Form.xml';
  const alone = await discover({ io: io([]), formPath, decode });
  assert.equal(alone.formName, 'Справочник.ИИА_Подключения.Форма.ФормаЭлемента');
  assert.deepEqual(alone.roots, { '': 'P/src/cfe/Ext' });
  assert.equal(alone.openGlobals, true);
  assert.match(alone.baseMissing, /^Не найдена базовая конфигурация расширения — укажите её в настройках проекта/);
  assert.deepEqual(alone.commonModules, ['ИИА_Общий']);
  // The base the host found (bound outside the project): the extension over it, no warning.
  files['E:/AT/src/cf/Configuration.xml'] = base;
  const bound = await discover({ io: io(['E:/AT/src/cf']), formPath, decode });
  assert.deepEqual(bound.roots, { '': 'E:/AT/src/cf', Ext: 'P/src/cfe/Ext' });
  assert.equal(bound.openedExtension, 'Ext');
  assert.equal(bound.baseMissing, undefined);
  assert.equal(bound.openGlobals, undefined);
  // A path of no dump is no form of one.
  assert.equal(await discover({ io: io([]), formPath: 'P/Form.xml', decode }), null);
});

test('the variants of a form give the paths of the same form in the configuration and in each extension', async () => {
  const ext = '<MetaDataObject><Configuration><Properties><ConfigurationExtensionPurpose>Customization</ConfigurationExtensionPurpose></Properties>'
    + '<ChildObjects><Document>Заказ</Document></ChildObjects></Configuration></MetaDataObject>';
  const base = '<MetaDataObject><Configuration><ChildObjects><Document>Заказ</Document></ChildObjects></Configuration></MetaDataObject>';
  const rel = 'Documents/Заказ/Forms/Форма/Ext/Form.xml';
  const files = { 'P/src/cfe/Ext/Configuration.xml': ext, 'E:/AT/src/cf/Configuration.xml': base,
    'E:/AT/src/cfe/ext/Configuration.xml': ext, ['E:/AT/src/cfe/ext/' + rel]: '<Form/>',
    ['P/src/cfe/Ext/' + rel]: '<Form/>', ['E:/AT/src/cf/' + rel]: '<Form/>' };
  const io = { readBytes: async (p) => (files[p] == null ? null : new TextEncoder().encode(files[p])),
    baseConfigurations: async () => ['E:/AT/src/cf'], extensionConfigurations: async () => ['E:/AT/src/cfe/ext'] };
  const v = await formVariants({ io, formPath: 'P/src/cfe/Ext/' + rel, decode: (b) => new TextDecoder().decode(b) });
  assert.equal(v.basePath, 'E:/AT/src/cf/' + rel);
  assert.deepEqual(v.exts.map((e) => [e.name, e.path]), [['Ext', 'P/src/cfe/Ext/' + rel]]);
  assert.equal(v.openedExtension, 'Ext');
  const keys = [];
  io.cacheGet = async (_dir, key) => {
    keys.push(key);
    return JSON.stringify({ files: { 'E:/AT/src/cf/Configuration.xml': 'unchanged' } });
  };
  io.statMany = async () => ['unchanged'];
  for (const root of ['P/src/cfe/Ext', 'E:/AT/src/cfe/ext'])
    assert.equal((await analyzeForm({ io, formPath: root + '/' + rel, decode: (b) => new TextDecoder().decode(b) })).cached, 'disk');
  assert.notEqual(keys[0], keys[1]);
});

test('code of no export: a common module of the configuration given, a fragment run in a procedure, the lines picked', () => {
  const fragment = wrapFragment('А = Общий.Цена(1, 2, 3);\nОбщий.Нет();\nБ = Неизвестная;');
  assert.equal(fragment.shift, 1);
  assert.equal(wrapFragment('Процедура П()\nКонецПроцедуры').shift, 0);
  const run = (lines, context) => {
    const loose = mountLoose(index({}).source, { context });
    const source = Object.assign(Object.create(loose), { read: (owner, rel) => (owner === '' && rel === LOOSE_REL ? fragment.text : loose.read(owner, rel)) });
    return pickLines(staticCheck(new ConfigIndex(source), { rel: LOOSE_REL }), { lines, shift: fragment.shift }).errors.map((e) => [e.line, e.message]);
  };
  assert.deepEqual(run(), [
    [1, 'Слишком много фактических параметров (Цена)'],
    [2, 'Метод объекта не обнаружен (Нет)'],
    [3, 'Переменная не определена (Неизвестная)'],
  ]);
  assert.deepEqual(run([2, 3]).map((e) => e[0]), [2, 3]);
  // A client module: the server common module is not there.
  assert.ok(run(undefined, 'client').some(([line, message]) => line === 1 && /Общий/.test(message)));
});

test('query texts: the syntax, tables and fields of a literal text; parameters unset when the query runs', () => {
  const rel = 'Catalogs/Товары/Ext/ManagerModule.bsl';
  const src = [
    'Процедура П() Экспорт',                                                             // 1
    '\tЗ = Новый Запрос("ВЫБРАТЬ Т.Ссылка ИЗ Справочник.Товарр КАК Т");',               // 2
    '\tЗапрос = Новый Запрос;',                                                          // 3
    '\tЗапрос.Текст = "ВЫБРАТЬ',                                                          // 4
    '\t|\tТ.Артикл, Т.Код, Т.Штрихкоды, ЗНАЧЕНИЕ(Справочник.Товары.ПустаяСсылка)',       // 5
    '\t|ИЗ Справочник.Товары КАК Т ГДЕ Т.Производитель = &Производитель И Т.Код = &Код";', // 6
    '\tЗапрос.УстановитьПараметр("Код", 1);',                                            // 7
    '\tР = Запрос.Выполнить();',                                                         // 8
    '\tЗ2 = Новый Запрос("ВЫБРАТЬ ИЗ ГДЕ");',                                            // 9
    '\tТекст = "ВЫБРАТЬ Т.Ссылка ИЗ Справочник.Товары КАК Т ГДЕ " + Условие;',           // 10: a part, unchecked syntax
    'КонецПроцедуры',
  ].join('\n');
  const errs = check(rel, src).filter((e) => /запрос/i.test(e[1]));
  assert.deepEqual(errs.map((e) => [e[0], e[1]]), [
    [2, 'Ошибка в тексте запроса: Таблица не найдена "Справочник.Товарр"'],
    [5, 'Ошибка в тексте запроса: Поле не найдено "Т.Артикл"'],
    [8, 'Не задано значение параметра "Производитель" запроса'],
    [9, 'Ошибка в тексте запроса: Ожидается выражение. Получено «ИЗ»'],
  ]);
  const r = staticCheck(index({ [rel]: src }), { rel });
  assert.deepEqual(r.errors.find((e) => e.line === 5).suggest, ['Артикул']);
  // A query passed on, its parameters set elsewhere: not checked.
  const passed = 'Процедура П() Экспорт\n\tЗ = Новый Запрос("ВЫБРАТЬ 1 ГДЕ &А");\n\tЗаполнить(З);\n\tЗ.Выполнить();\nКонецПроцедуры\nПроцедура Заполнить(З)\nКонецПроцедуры';
  assert.deepEqual(check(rel, passed), []);
});

test('query parameters: a date as the period of Остатки, where a boundary is meant', () => {
  const rel = 'Catalogs/Товары/Ext/ManagerModule.bsl';
  const src = [
    'Процедура П(Документ, Д) Экспорт',                                                            // 1
    '\tЗапрос = Новый Запрос;',                                                                     // 2
    '\tЗапрос.Текст = "ВЫБРАТЬ Т.Товар ИЗ РегистрНакопления.Запасы.Остатки(&Период, ) КАК Т',       // 3
    '\t|ОБЪЕДИНИТЬ ВСЕ ВЫБРАТЬ Т.Товар ИЗ РегистрНакопления.Запасы.Остатки(&Начало, ) КАК Т',      // 4
    '\t|ОБЪЕДИНИТЬ ВСЕ ВЫБРАТЬ Т.Товар ИЗ РегистрНакопления.Запасы.Обороты(&Конец, ) КАК Т";',      // 5
    '\tКонец = КонецДня(Д);',                                                                       // 6
    '\tЗапрос.УстановитьПараметр("Период", Документ.Дата);',                                       // 7
    '\tЗапрос.УстановитьПараметр("Начало", НачалоДня(Д));',                                        // 8
    '\tЗапрос.УстановитьПараметр("Конец", Конец);',                                                 // 9
    '\tЗапрос.Выполнить();',                                                                        // 10
    'КонецПроцедуры',
  ].join('\n');
  const periods = (text) => check(rel, text).filter((e) => /виртуальной таблицы/.test(e[1])).map((e) => [e[0], e[1].replace(/:.*/, '')]);
  assert.deepEqual(periods(src), [[7, 'Параметр "Период" — период виртуальной таблицы РегистрНакопления.Запасы.Остатки — получает дату (дата документа)']]);
  // The end of a day through a variable, the current moment; a boundary and a moment are right.
  const end = src.replace('Документ.Дата);', 'Конец);').replace('НачалоДня(Д));', 'ТекущаяДатаСеанса());');
  assert.deepEqual(periods(end).map((e) => e[0]), [7, 8]);
  assert.match(periods(end)[0][1], /конец периода/);
  const bound = src.replace('Документ.Дата);', 'Новый Граница(Документ.Дата, ВидГраницы.Включая));').replace('НачалоДня(Д));', 'Документ.МоментВремени());');
  assert.deepEqual(periods(bound), []);
});

test('runtime names: Новый Структура takes any values, Тип of a family, waiting handlers of a global module, an empty supplied module', () => {
  const rel = 'Catalogs/Товары/Ext/ManagerModule.bsl';
  assert.deepEqual(check(rel, 'Процедура П() Экспорт\n\tС = Новый Структура("А, Б, В", 1, 2, 3);\n\tТ = Тип("ОбъектМетаданных");\n\tФ = Тип("УправляемаяФорма");\nКонецПроцедуры'), []);
  const formRel = 'Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form/Module.bsl';
  const glob = {
    'Configuration.xml': '<Configuration><ChildObjects><Catalog>Товары</Catalog><Catalog>Контрагенты</Catalog><CommonModule>Глобальный</CommonModule></ChildObjects></Configuration>',
    'CommonModules/Глобальный.xml': cm({ Global: 'true', ClientManagedApplication: 'true' }),
    'CommonModules/Глобальный/Ext/Module.bsl': 'Процедура Тик() Экспорт\nКонецПроцедуры\n',
  };
  const files = { ...glob, [formRel]: '&НаКлиенте\nПроцедура П()\n\tПодключитьОбработчикОжидания("Тик", 1);\n\tПодключитьОбработчикОжидания("Нет", 1);\nКонецПроцедуры',
    'Catalogs/Товары.xml': CATALOG, 'Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form.xml': FORM };
  const idx = new ConfigIndex({ extensions: [], read: (owner, r) => (owner ? null : files[r] ?? null), commonModules: () => ['Глобальный'] });
  const msgs = staticCheck(idx, { rel: formRel }).errors.map((e) => e.message);
  assert.ok(!msgs.some((m) => m.includes('(Тик)')), msgs.join('\n'));
  assert.ok(msgs.some((m) => m.includes('(Нет)')), msgs.join('\n'));
  const withHandlers = '<Form><Events><Event name="OnOpen">ПриОткрытии</Event></Events><Attributes/></Form>';
  const empty = staticCheck(index({ [formRel]: '\uFEFF', 'Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form.xml': withHandlers }), { rel: formRel }).errors;
  assert.deepEqual(empty, []);
});

test('division by zero: a literal 0 for certain; a field of data not tested before, one warning a divisor', () => {
  const rel = 'Catalogs/Товары/Ext/ManagerModule.bsl';
  const src = [
    'Процедура П(Таблица, Делитель) Экспорт',                    // 1
    '\tА = 1 / 0;',                                              // 2
    '\tДля Каждого Строка Из Таблица Цикл',                      // 3
    '\t\tЦена = Строка.Сумма / Строка.Количество;',              // 4
    '\t\tНДС = Строка.СуммаНДС / Строка.Количество;',            // 5
    '\t\tЕсли Строка.Коэффициент <> 0 Тогда',                    // 6
    '\t\t\tК = Строка.Количество / Строка.Коэффициент;',         // 7
    '\t\tКонецЕсли;',                                            // 8
    '\t\tЕсли Строка.Вес = 0 Тогда Продолжить; КонецЕсли;',      // 9
    '\t\tВ = Строка.Сумма / Строка.Вес;',                        // 10
    '\t\tУ = ?(Строка.Мест = 0, 0, Строка.Сумма / Строка.Мест);', // 11
    '\t\tД = Строка.Сумма / Делитель + Строка.Сумма / (60 * 60 * 24) + Строка.Сумма / Макс(Строка.Дни, 1);', // 12
    '\tКонецЦикла;',
    'КонецПроцедуры',
  ].join('\n');
  const r = staticCheck(index({ [rel]: src }), { rel });
  assert.deepEqual(r.errors.filter((e) => /Деление/.test(e.message)).map((e) => [e.line, e.message, e.certain, e.context]), [
    [2, 'Деление на 0', true, []],
    [4, 'Деление на Строка.Количество без проверки на 0 (строки 4, 5)', false, ['данные']],
  ]);
});

test('division by zero: a field every structure of the module keeps from zero is kept on a value looked up', () => {
  const rel = 'Catalogs/Товары/Ext/ManagerModule.bsl';
  const src = [
    'Функция Единицы(Выборка)',                                                          // 1
    '\tРезультат = Новый Соответствие;',                                                 // 2
    '\tПока Выборка.Следующий() Цикл',                                                   // 3
    '\t\tЕдиница = Новый Структура("Представление, Коэффициент, Вес", "", 1, Выборка.Вес);', // 4
    '\t\tЕсли Выборка.Коэффициент > 0 Тогда',                                            // 5
    '\t\t\tЕдиница.Коэффициент = Выборка.Коэффициент;',                                  // 6
    '\t\tИначеЕсли Выборка.Тонны Тогда',                                                 // 7
    '\t\t\tЕдиница.Коэффициент = 0.001;',                                                // 8
    '\t\tКонецЕсли;',                                                                    // 9
    '\t\tРезультат.Вставить(Выборка.Ссылка, Единица);',                                  // 10
    '\t\tРезультат.Вставить(Выборка.Код, Новый Структура("Выход", ?(Выборка.Выход > 0, Выборка.Выход, 1)));', // 11
    '\tКонецЦикла;',                                                                     // 12
    '\tВозврат Результат;',                                                              // 13
    'КонецФункции',                                                                      // 14
    'Процедура П(Таблица, Выборка, Единицы) Экспорт',                                    // 15
    '\tДля Каждого Строка Из Таблица Цикл',                                              // 16
    '\t\tЕдиница = Единицы.Получить(Строка.Номенклатура);',                              // 17
    '\t\tК = Строка.Количество / Единица.Коэффициент + Строка.Сумма / Единицы[Строка.Код].Выход;', // 18
    '\t\tВ = Строка.Количество / Единица.Вес;',                                          // 19
    '\t\tС = Строка.Сумма / Выборка.Выход;',                                             // 20
    '\tКонецЦикла;',                                                                     // 21
    'КонецПроцедуры',                                                                    // 22
  ].join('\n');
  const messages = (text) => staticCheck(index({ [rel]: text }), { rel }).errors.filter((e) => /Деление/.test(e.message)).map((e) => [e.line, e.message]);
  // Единица.Коэффициент is kept; Единица.Вес comes from the data; Выборка is a row of a query, not a looked-up value.
  // Единицы[…].Выход is a member of an index, not of a variable: it stays (lookupRoots takes variables).
  assert.deepEqual(messages(src), [
    [18, 'Деление на Единицы[Строка.Код].Выход без проверки на 0'],
    [19, 'Деление на Единица.Вес без проверки на 0'],
    [20, 'Деление на Выборка.Выход без проверки на 0'],
  ]);
  // A ЗаполнитьЗначенияСвойств into a new row of a collection writes no structure.
  const rows = '\tЗаполнитьЗначенияСвойств(Таблица.Добавить(), Выборка);\n\tСтрока = Таблица.Добавить();\n\tЗаполнитьЗначенияСвойств(Строка, Выборка);\n';
  assert.deepEqual(messages(src.replace('\tВозврат Результат;', rows + '\tВозврат Результат;')).map(([, m]) => m), [
    'Деление на Единицы[Строка.Код].Выход без проверки на 0', 'Деление на Единица.Вес без проверки на 0', 'Деление на Выборка.Выход без проверки на 0',
  ]);
  // A write that may be 0 anywhere in the module, or a ЗаполнитьЗначенияСвойств without a list, keeps nothing.
  assert.ok(messages(src.replace('Единица.Коэффициент = 0.001;', 'Единица.Коэффициент = Выборка.Тонны;')).some(([, m]) => /Единица\.Коэффициент/.test(m)));
  assert.ok(messages(src.replace('\tВозврат Результат;', '\tЗаполнитьЗначенияСвойств(Единица, Выборка);\n\tВозврат Результат;')).some(([, m]) => /Единица\.Коэффициент/.test(m)));
});

test('a query text assembled on branches: each text checked, the error at the piece that writes it, with its branch', () => {
  const rel = 'Catalogs/Товары/Ext/ManagerModule.bsl';
  const src = [
    'Функция Найти(Отбор, ТолькоАктивные) Экспорт',                                       // 1
    '\tЗапрос = Новый Запрос;',                                                             // 2
    '\tТекст = "ВЫБРАТЬ Т.Ссылка ИЗ Справочник.Товары КАК Т ГДЕ ИСТИНА";',                 // 3
    '\tЕсли ЗначениеЗаполнено(Отбор) Тогда',                                                // 4
    '\t\tТекст = Текст + " И Т.Артикл = &Отбор";',                                          // 5
    '\t\tЗапрос.УстановитьПараметр("Отбор", Отбор);',                                       // 6
    '\tКонецЕсли;',                                                                         // 7
    '\tЕсли ТолькоАктивные Тогда',                                                          // 8
    '\t\tТекст = Текст + " И НЕ Т.ПометкаУдаления)";',                                      // 9
    '\tКонецЕсли;',                                                                         // 10
    '\tЗапрос.Текст = Текст;',                                                              // 11
    '\tВозврат Запрос.Выполнить();',                                                        // 12
    'КонецФункции',
  ].join('\n');
  const errs = check(rel, src).filter((e) => /запрос/i.test(e[1]));
  assert.deepEqual(errs.map((e) => [e[0], e[1], e[2]]), [
    [5, 'Ошибка в тексте запроса: Поле не найдено "Т.Артикл" (при ЗначениеЗаполнено(Отбор))', 'runtime'],
    // Syntax of some branches only: may be of a value the branch leaves unset — depends on the data.
    [9, 'Ошибка в тексте запроса: Лишняя закрывающая скобка. Получено «)» (при ТолькоАктивные)', 'data'],
  ]);
});

test('query names the method does not own: a query of a helper, a name СтрЗаменить replaces, a name asked about first', () => {
  const rel = 'Catalogs/Товары/Ext/ManagerModule.bsl';
  const q = (body) => check(rel, 'Функция Ф(Парам) Экспорт\n' + body + '\nКонецФункции\nФункция НовыйЗапросТоваров() Экспорт\n\tЗ = Новый Запрос;\n\tЗ.УстановитьПараметр("Код", 1);\n\tВозврат З;\nКонецФункции')
    .filter((e) => /запрос/i.test(e[1])).map((e) => e[1]);
  // A query a helper made (and set the parameters of).
  assert.deepEqual(q('\tЗапрос = НовыйЗапросТоваров();\n\tЗапрос.Текст = "ВЫБРАТЬ Т.Ссылка ИЗ Справочник.Товары КАК Т ГДЕ Т.Код = &Код";\n\tВозврат Запрос.Выполнить();'), []);
  // A placeholder of the text replaced before the run.
  assert.deepEqual(q('\tЗапрос = Новый Запрос("ВЫБРАТЬ Т.Ссылка ИЗ Справочник.ИмяСправочника КАК Т");\n\tЗапрос.Текст = СтрЗаменить(Запрос.Текст, "ИмяСправочника", Парам);\n\tВозврат Запрос.Выполнить();'), []);
  assert.deepEqual(q('\tЗ = Новый Запрос("ВЫБРАТЬ Т.Склад ИЗ Справочник.Товары КАК Т");\n\tВозврат З.Выполнить();'), ['Ошибка в тексте запроса: Поле не найдено "Т.Склад"']);
  // A text a function rewrites before the run: what the function gives is checked, assembled.
  const rewritten = (fn) => check(rel, 'Функция Ф() Экспорт\n\tЗ = Новый Запрос;\n\tТ = "ВЫБРАТЬ Т.Ссылка ИЗ Справочник.ИмяКонтрактов КАК Т";\n\tТ = Заменить(Т);\n\tЗ.Текст = Т;\n\tВозврат З.Выполнить();\nКонецФункции\n'
    + 'Функция Заменить(Т)\n\tВозврат СтрЗаменить(Т, "ИмяКонтрактов", "' + fn + '");\nКонецФункции').filter((e) => /запрос/i.test(e[1])).map((e) => e[1]);
  assert.deepEqual(rewritten('Товары'), []);
  assert.deepEqual(rewritten('Контракты'), ['Ошибка в тексте запроса: Таблица не найдена "Справочник.Контракты"']);
});

test('query shape and values: aliases, grouping, unions, temporary tables, ЗНАЧЕНИЕ, a field through a reference', () => {
  const rel = 'Catalogs/Товары/Ext/ManagerModule.bsl';
  const q = (text, tail = '') => check(rel, 'Функция Ф() Экспорт\n\tЗ = Новый Запрос("' + text + '");\n' + tail + '\tВозврат З.Выполнить();\nКонецФункции')
    .filter((e) => /запрос/i.test(e[1])).map((e) => e[1].replace('Ошибка в тексте запроса: ', ''));
  assert.deepEqual(q('ВЫБРАТЬ Х.Ссылка ИЗ Справочник.Товары КАК Т'), ['Не определен псевдоним "Х"']);
  assert.deepEqual(q('ВЫБРАТЬ Т.Ref, Т.Артикул ИЗ Catalog.Товары КАК Т'), []);
  assert.deepEqual(q('ВЫБРАТЬ Т.Производитель.ИНН, Т.Производитель.Нет ИЗ Справочник.Товары КАК Т'), ['Поле не найдено "Т.Производитель.Нет"']);
  assert.deepEqual(q('ВЫБРАТЬ Т.Ссылка ИЗ Справочник.Товары КАК Т ГДЕ ЗНАЧЕНИЕ(Перечисление.Статусы.Нет) = ЗНАЧЕНИЕ(Перечисление.Статусы.Новый)'), ['Предопределенное значение не найдено (Перечисление.Статусы.Нет)']);
  assert.deepEqual(q('ВЫБРАТЬ Т.Артикул, КОЛИЧЕСТВО(Т.Ссылка) ИЗ Справочник.Товары КАК Т СГРУППИРОВАТЬ ПО Т.Производитель'), ['Поле "Т.Артикул" не входит в группировку']);
  assert.deepEqual(q('ВЫБРАТЬ Т.Производитель.ИНН, КОЛИЧЕСТВО(Т.Ссылка) ИЗ Справочник.Товары КАК Т СГРУППИРОВАТЬ ПО Т.Производитель'), []);
  assert.deepEqual(q('ВЫБРАТЬ 1 КАК А, 2 КАК А ОБЪЕДИНИТЬ ВЫБРАТЬ 3'), ['Повторяющийся псевдоним поля "А"', 'Разное количество полей в объединяемых запросах']);
  assert.deepEqual(q('ВЫБРАТЬ НЕТФУНКЦИИ(1) КАК А'), ['Неизвестная функция "НЕТФУНКЦИИ"']);
  // The columns of a tabular section named without an alias.
  assert.deepEqual(q('ВЫБРАТЬ Т.Штрихкоды.(Штрихкод КАК Ш) КАК Ш ИЗ Справочник.Товары КАК Т'), []);
  // Temporary tables: of the batch by their columns; one the batch does not put — only for a query used just to run.
  assert.deepEqual(q('ВЫБРАТЬ 1 КАК А ПОМЕСТИТЬ ВТ; ВЫБРАТЬ ВТ.Б ИЗ ВТ КАК ВТ'), ['Поле не найдено "ВТ.Б"']);
  assert.deepEqual(q('ВЫБРАТЬ ВТ.А ИЗ ВТНет КАК ВТ'), ['Таблица не найдена "ВТНет"']);
  assert.deepEqual(q('ВЫБРАТЬ ВТ.А ИЗ ВТНет КАК ВТ', '\tЗ.МенеджерВременныхТаблиц = Новый МенеджерВременныхТаблиц;\n'), []);
  assert.deepEqual(q('ВЫБРАТЬ ВТ.А ИЗ ВТНет КАК ВТ', '\tЗапросы = Новый Массив;\n\tЗапросы.Добавить(З);\n'), []);
});

test('code that asks the configuration first: the dump answers, a branch it never takes is not checked', () => {
  const rel = 'Catalogs/Товары/Ext/ManagerModule.bsl';
  const files = {
    'Configuration.xml': '<Configuration><ChildObjects><Subsystem>Продажи</Subsystem><Catalog>Товары</Catalog><Catalog>Склады</Catalog></ChildObjects></Configuration>',
    'Subsystems/Продажи.xml': '<MetaDataObject><Subsystem><Properties><Name>Продажи</Name></Properties><ChildObjects><Subsystem>Скидки</Subsystem></ChildObjects></Subsystem></MetaDataObject>',
  };
  // The BSP's functions, here of the module itself.
  const helpers = '\nФункция ПодсистемаСуществует(П)\n\tВозврат Истина;\nКонецФункции\nФункция ЕстьРеквизитОбъекта(И, М)\n\tВозврат Истина;\nКонецФункции';
  const q = (body) => check(rel, 'Функция Ф(Имя) Экспорт\n' + body + '\nКонецФункции' + helpers, files).map((e) => [e[0], e[1]]);
  const query = '\tЗ = Новый Запрос("ВЫБРАТЬ Т.Склад ИЗ Справочник.Товары КАК Т");\n\tВозврат З.Выполнить();';
  const miss = [[3, 'Ошибка в тексте запроса: Поле не найдено "Т.Склад"']];
  // A subsystem the configuration lacks: the rest of the method never runs here.
  assert.deepEqual(q('\tЕсли Не ПодсистемаСуществует("Продажи.Бонусы") Тогда Возврат Неопределено; КонецЕсли;\n' + query), []);
  // One it has: the field is wrong for certain.
  assert.deepEqual(q('\tЕсли Не ПодсистемаСуществует("Продажи.Скидки") Тогда Возврат Неопределено; КонецЕсли;\n' + query), miss);
  // An attribute asked about: absent — the branch is dead; Метаданные.….Найти of an object that exists — checked.
  assert.deepEqual(q('\tЕсли ЕстьРеквизитОбъекта("Склад", Метаданные.Справочники.Товары) Тогда\n' + query + '\n\tКонецЕсли;'), []);
  assert.deepEqual(q('\tЕсли Метаданные.Справочники.Найти("Склады") <> Неопределено Тогда\n' + query + '\n\tКонецЕсли;'), miss);
  // A name the code computes: no answer, the branch is not reported.
  assert.deepEqual(q('\tЕсли ПодсистемаСуществует(Имя) Тогда\n' + query + '\n\tКонецЕсли;'), []);
  // Not only queries: a manager of an object the configuration lacks, in a branch it never takes.
  assert.deepEqual(q('\tЕсли Метаданные.Справочники.Найти("Цены") <> Неопределено Тогда\n\t\tВозврат Справочники.Цены.ПустаяСсылка();\n\tКонецЕсли;'), []);
});

// The synthetic error corpus (packages/1c-form-viewer/tests/fixtures/check-corpus, 2026-10-11): the rules of the
// language the parser and the check left out. Each is silent on the AT configuration (the false-positive gate).
const parseErrors = (rel, text, files = {}) => staticCheck(index({ [rel]: text, ...files }), { rel }).parseErrors.map((e) => [e.line, e.message]);

test('corpus: declarations, returns, labels, Ждать, the end of a method, statements that are not', () => {
  const rel = 'CommonModules/Общий/Ext/Module.bsl';
  const src = [
    'Функция А(П) Экспорт',             // 1
    '\tПерем Х;',                        // 2: before the statements — fine
    '\tХ = П;',                          // 3
    '\tПерем У;',                        // 4: after them
    '\tЕсли Х Тогда',                    // 5
    '\t\tВозврат;',                      // 6: a function returns a value
    '\tКонецЕсли;',                      // 7
    '\tПерейти ~Нет;',                   // 8
    '\tПерейти ~Есть;',                  // 9
    '\t~Есть:',                          // 10
    '\tОтвет = Ждать Ф();',              // 11: not Асинх
    '\tХ();',                            // 12: a variable is no method
    '\tВозврат Х;',                      // 13
    'КонецФункции',                      // 14
    'Асинх Функция Ф()',                 // 15
    '\tВозврат Ждать Ф();',              // 16
    'КонецФункции',                      // 17
    'Процедура Б()',                     // 18
    '\tПерем Л Экспорт;',                // 19
    'КонецПроцедуры'].join('\n');        // 20
  assert.deepEqual(check(rel, src).map((e) => [e[0], e[1]]), [
    [4, 'Объявление локальных переменных (Перем) должно предшествовать операторам метода'],
    [6, 'Функция должна возвращать значение: Возврат без выражения'],
    [8, 'Метка не определена (Нет)'],
    [11, 'Оператор Ждать (Await) может употребляться только в асинхронной процедуре или функции (Асинх)'],
    [12, 'Процедура или функция с указанным именем не определена (Х)'],
    [19, 'Экспорт у локальной переменной недопустим (Л)'],
  ]);
  // Функция … КонецПроцедуры, 1 = А; Ф() = 1; — the parser's, at their lines.
  assert.deepEqual(parseErrors(rel, 'Функция А() Экспорт\n\tВозврат 1;\nКонецПроцедуры'), [[3, "Ожидается ключевое слово 'КонецФункции' ('EndFunction')"]]);
  assert.deepEqual(parseErrors(rel, 'Процедура А() Экспорт\n\tБ = 1;\n\t1 = Б;\nКонецПроцедуры'), [[3, 'Неопознанный оператор']]);
  assert.deepEqual(parseErrors(rel, 'Функция А() Экспорт\n\tА() = 1;\nКонецФункции'), [[2, 'Неопознанный оператор']]);
});

test('corpus: the module: its Перем, the preprocessor, the compilation directives', () => {
  const obj = 'Catalogs/Товары/Ext/ObjectModule.bsl';
  assert.deepEqual(check(obj, 'Перем А;\nПерем А;\nПроцедура П() Экспорт\nКонецПроцедуры\nПерем Б;').map((e) => [e[0], e[1]]), [
    [2, 'Переменная с указанным именем уже определена (А)'],
    [5, 'Объявление переменных модуля (Перем) должно предшествовать процедурам и функциям (Б)'],
  ]);
  assert.deepEqual(check('CommonModules/Общий/Ext/Module.bsl', 'Перем А;\nФункция Цена() Экспорт\n\tВозврат А;\nКонецФункции').map((e) => [e[0], e[1]]), [
    [1, 'Переменные модуля не допускаются в общем модуле (А)'],
  ]);
  // Balanced, with branches of their own: fine.
  const ok = '#Область А\n#Если Сервер Тогда\nПроцедура П() Экспорт\nКонецПроцедуры\n#Иначе\nПроцедура П() Экспорт\nКонецПроцедуры\n#КонецЕсли\n#КонецОбласти';
  assert.deepEqual(check(obj, ok), []);
  assert.deepEqual(check(obj, '#Если Сервер Тогда\n#Область А\nПроцедура П() Экспорт\nКонецПроцедуры\n#КонецОбласти\n#КонецОбласти').map((e) => [e[0], e[1]]), [
    [1, 'Ошибка препроцессора: #Если без #КонецЕсли'],
    [6, 'Ошибка препроцессора: #КонецОбласти без #Область'],
  ]);
  assert.deepEqual(parseErrors('Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form/Module.bsl', '&НаКлентe\nПроцедура П()\nКонецПроцедуры\n&НаКлиенте\nПроцедура К()\nКонецПроцедуры'),
    [[1, 'Неизвестная директива компиляции (&НаКлентe)']]);
});

test('corpus: the client and the server, a common module procedure as a function', () => {
  const src = ['Процедура П() Экспорт', '\tС = Справочники.Товары;', '\tП = ПараметрыСеанса;', '\tМ = Метаданные;', 'КонецПроцедуры'].join('\n');
  // On the server all of it is fine; on the client the managers are not compiled.
  assert.deepEqual(check('CommonModules/Общий/Ext/Module.bsl', src.replace('Процедура П()', 'Процедура П2()')), []);
  assert.deepEqual(check('CommonModules/ОбщийКлиент/Ext/Module.bsl', src), [
    [2, 'Переменная не определена (Справочники)', 'context', 'config'],
    [3, 'Переменная не определена (ПараметрыСеанса)', 'context', 'config'],
    [4, 'Переменная не определена (Метаданные)', 'context', 'platform'],
  ]);
  const files = { 'CommonModules/Общий/Ext/Module.bsl': 'Процедура Записать(А) Экспорт\nКонецПроцедуры\nАсинх Процедура Позже() Экспорт\nКонецПроцедуры' };
  assert.deepEqual(check('Catalogs/Товары/Ext/ObjectModule.bsl', 'Процедура П() Экспорт\n\tОбщий.Записать(1);\n\tА = Общий.Записать(1);\n\tБ = Общий.Позже();\nКонецПроцедуры', files).map((e) => [e[0], e[1]]), [
    [3, 'Обращение к процедуре как к функции (Записать)'],
  ]);
  const form = 'Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form/Module.bsl';
  assert.deepEqual(check(form, ['&НаКлиенте', 'Процедура К()', '\tД = РеквизитФормыВЗначение("Объект");', 'КонецПроцедуры',
    '&НаСервере', 'Процедура С()', '\tД = РеквизитФормыВЗначение("Объект");', 'КонецПроцедуры',
    '&НаСервереБезКонтекста', 'Функция Б()', '\tЗаголовок = "x";', '\tОстаток = 1;', '\tВозврат Остаток;', 'КонецФункции'].join('\n')), [
    [3, 'Процедура или функция с указанным именем не определена (РеквизитФормыВЗначение)', 'context', 'platform'],
    [11, 'Свойство или реквизит формы недоступен в методе без контекста (Заголовок): присваивается локальной переменной', 'context', 'config'],
  ]);
});

test('corpus: the metadata tree, НайтиПоРеквизиту, the columns of a tabular section of the form', () => {
  const src = ['Процедура П() Экспорт',
    '\tР = Метаданные.Справочники.Товары.Реквизиты.Артикул;',           // 2
    '\tР = Метаданные.Справочники.Товары.Реквизиты.Артикл;',            // 3
    '\tР = Метаданные.Справочники.Товары.ТабличныеЧасти.Штрихкоды;',    // 4
    '\tР = Метаданные.Перечисления.Статусы.ЗначенияПеречисления.Новый;', // 5
    '\tР = Метаданные.Перечисления.Статусы.ЗначенияПеречисления.Нет;',   // 6
    '\tР = Метаданные.Справочники.Товары.Формы.Любая;',                 // 7: not followed
    '\tТ = Справочники.Товары.НайтиПоРеквизиту("Артикул", 1);',        // 8
    '\tТ = Справочники.Товары.НайтиПоРеквизиту("Артикл", 1);',         // 9
    'КонецПроцедуры'].join('\n');
  assert.deepEqual(check('CommonModules/Общий/Ext/Module.bsl', src.replace('Процедура П()', 'Процедура П2()')).map((e) => [e[0], e[1]]), [
    [3, 'Поле объекта не обнаружено (Артикл)'],
    [6, 'Поле объекта не обнаружено (Нет)'],
    [9, 'Реквизит не найден (Артикл)'],
  ]);
  const form = 'Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form/Module.bsl';
  const rows = ['&НаКлиенте', 'Процедура К()', '\tДля Каждого Стр Из Объект.Штрихкоды Цикл', '\t\tА = Стр.Штрихкод + Стр.НомерСтроки + Стр.ПолучитьИдентификатор();',
    '\t\tБ = Стр.Штрихкодд;', '\tКонецЦикла;', '\tВ = Объект.Штрихкоды[0].Нет;', 'КонецПроцедуры'].join('\n');
  assert.deepEqual(check(form, rows).map((e) => [e[0], e[1]]), [[5, 'Поле объекта не обнаружено (Штрихкодд)'], [7, 'Поле объекта не обнаружено (Нет)']]);
  // A form that adds columns to the tabular section: its rows are open.
  const added = FORM.replace('<MainAttribute>true</MainAttribute>', '<MainAttribute>true</MainAttribute><Columns><AdditionalColumns table="Объект.Штрихкоды"><Column name="Нет" id="9"/></AdditionalColumns></Columns>');
  assert.deepEqual(check(form, rows, { 'Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form.xml': added }), []);
});

test('a server type on the client: the platform words and why — the type exists, only on the server', () => {
  const fragment = wrapFragment('З = Новый Запрос;');
  const loose = mountLoose(index({}).source, { context: 'client' });
  const source = Object.assign(Object.create(loose), { read: (owner, rel) => (owner === '' && rel === LOOSE_REL ? fragment.text : loose.read(owner, rel)) });
  const e = staticCheck(new ConfigIndex(source), { rel: LOOSE_REL }).errors.find((x) => /Запрос/.test(x.message));
  assert.equal(e.message, 'Тип не определен (Запрос)');
  assert.equal(e.kind, 'context');
  assert.match(e.because, /только на сервере/);
});

test('a command module takes client and server methods; an out-of-context directive is flagged and a call to it is «не определена»', () => {
  const rel = 'CommonCommands/РазрешитьЗапуск/Ext/CommandModule.bsl';
  const text = '&НаКлиенте\nПроцедура ОбработкаКоманды(ПараметрКоманды, ПараметрыВыполненияКоманды)\n\tР = НаСервере();\nКонецПроцедуры\n\n&НаСервереБезКонтекста\nФункция НаСервере()\n\tВозврат 1;\nКонецФункции\n';
  const errors = check(rel, text).map((e) => [e[0], e[1]]);
  // The declaration of the server-directive method and the call that cannot reach it at run time.
  assert.ok(errors.some((e) => e[0] === 7 && /Директива компиляции &НаСервереБезКонтекста недопустима в модуле команды/.test(e[1])), JSON.stringify(errors));
  assert.ok(errors.some((e) => e[0] === 3 && e[1] === 'Процедура или функция с указанным именем не определена (НаСервере)'), JSON.stringify(errors));
  // &НаСервере is the command module's own (shlang «Директивы компиляции»; BSP calls one from ОбработкаКоманды).
  assert.deepEqual(check(rel, '&НаКлиенте\nПроцедура ОбработкаКоманды(ПараметрКоманды, ПараметрыВыполненияКоманды)\n\tЕсли Упрощенный() Тогда\n\tКонецЕсли;\nКонецПроцедуры\n\n&НаСервере\nФункция Упрощенный()\n\tВозврат Истина;\nКонецФункции\n'), []);
  // A plain client command module (default directive is client) is fine.
  assert.deepEqual(check(rel, '&НаКлиенте\nПроцедура ОбработкаКоманды(ПараметрКоманды, ПараметрыВыполненияКоманды)\n\tВспомогательная();\nКонецПроцедуры\n\nПроцедура Вспомогательная()\nКонецПроцедуры\n'), []);
});

// ВремСинтетика (8.5.4): a field is of its own kind, a value table or tree attribute is the form's data,
// a constants form's attribute has the constants, «Вызов сервера» without «Сервер» keeps a module on the client.
test('form data, field kinds, a constants set and a client module with ServerCall', () => {
  const formXml = `<Form><ChildItems><InputField name="Артикул" id="1"/><FormattedDocumentField name="Текст" id="2"/></ChildItems>
<Attributes><Attribute name="Дерево" id="1"><Type><v8:Type>v8:ValueTree</v8:Type></Type></Attribute>
<Attribute name="Таблица" id="2"><Type><v8:Type>v8:ValueTable</v8:Type></Type></Attribute>
<Attribute name="Набор" id="3"><Type><v8:Type>cfg:ConstantsSet</v8:Type></Type><MainAttribute>true</MainAttribute></Attribute></Attributes></Form>`;
  const files = { 'Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form.xml': formXml,
    'Configuration.xml': '<Configuration><ChildObjects><Catalog>Товары</Catalog><Constant>Период</Constant><CommonModule>Общий</CommonModule><CommonModule>ОбщийКлиент</CommonModule></ChildObjects></Configuration>',
    'Constants/Период.xml': '<MetaDataObject><Constant><Properties><Name>Период</Name></Properties></Constant></MetaDataObject>' };
  const src = ['&НаКлиенте', 'Процедура П()', '\tПерем Н, К;',
    '\tВетви = Дерево.ПолучитьЭлементы();',                // 4
    '\tСтрока = Таблица.НайтиПоИдентификатору(0);',        // 5
    '\tЭлементы.Текст.ПолучитьГраницыВыделения(Н, К);',     // 6: two of a formatted document
    '\tЭлементы.Артикул.ПолучитьГраницыВыделения(Н, К);',   // 7: four of an input field
    '\tА = Набор.Период;',                                 // 8
    '\tБ = Набор.Нет;',                                    // 9
    'КонецПроцедуры', '&НаСервере', 'Процедура С()', '\tТ = Таблица.Выгрузить();', 'КонецПроцедуры'].join('\n');
  const errors = check('Catalogs/Товары/Forms/ФормаЭлемента/Ext/Form/Module.bsl', src, files);
  assert.deepEqual(errors.map((e) => [e[0], e[1]]), [[7, 'Недостаточно фактических параметров (ПолучитьГраницыВыделения)'], [9, 'Поле объекта не обнаружено (Нет)']]);

  const client = { 'CommonModules/ОбщийКлиент.xml': cm({ Server: 'false', ServerCall: 'true', ClientManagedApplication: 'true' }) };
  const async = ['Асинх Процедура П() Экспорт', '\tЖдать ПредупреждениеАсинх("");', 'КонецПроцедуры'].join('\n');
  assert.deepEqual(check('CommonModules/ОбщийКлиент/Ext/Module.bsl', async, client), []);
});

test('a server module also on the ordinary client (БСП) sees Метаданные: the thick client compiles it', () => {
  const ordinary = { 'CommonModules/Общий.xml': cm({ Server: 'true', ExternalConnection: 'true', ClientOrdinaryApplication: 'true', ClientManagedApplication: 'false' }) };
  const text = 'Функция Имя() Экспорт\n\tВозврат Метаданные.Имя;\nКонецФункции\n';
  assert.deepEqual(check('CommonModules/Общий/Ext/Module.bsl', text, ordinary).filter((e) => /Метаданные/.test(e[1])), []);
  // The managed client still has no Метаданные.
  const managed = { 'CommonModules/ОбщийКлиент.xml': cm({ Server: 'false', ClientManagedApplication: 'true', ClientOrdinaryApplication: 'true' }) };
  assert.ok(check('CommonModules/ОбщийКлиент/Ext/Module.bsl', text, managed).some((e) => /Переменная не определена \(Метаданные\)/.test(e[1])));
});

test('a managed configuration compiles no server module for the ordinary client', () => {
  const extra = (mode) => ({ 'Configuration.xml': `<Configuration><Properties><DefaultRunMode>${mode}</DefaultRunMode></Properties><ChildObjects><CommonModule>Общий</CommonModule><CommonModule>ОбщийКлиент</CommonModule></ChildObjects></Configuration>`,
    'CommonModules/Общий.xml': cm({ Server: 'true', ExternalConnection: 'true', ClientOrdinaryApplication: 'true', ClientManagedApplication: 'false' }),
    'CommonModules/ОбщийКлиент.xml': cm({ Server: 'true', ClientOrdinaryApplication: 'false', ClientManagedApplication: 'false' }) });
  const text = 'Процедура А() Экспорт\n\tОбщийКлиент.Показать();\nКонецПроцедуры\n';
  const missing = (mode) => check('CommonModules/Общий/Ext/Module.bsl', text, extra(mode)).filter((e) => /Переменная не определена \(ОбщийКлиент\)/.test(e[1])).length;
  assert.equal(missing('ManagedApplication'), 0);
  assert.equal(missing('OrdinaryApplication'), 1);
});

test('a server module also on the ordinary client (БСП) makes Запрос and calls the server globals: the thick client has them', () => {
  const text = ['Функция Данные() Экспорт', '\tЗапрос = Новый Запрос;', '\tЕсли ТранзакцияАктивна() И ПравоДоступа("Чтение", Метаданные) Тогда', '\t\tВозврат ТекущаяДатаСеанса();', '\tКонецЕсли;', '\tВозврат Справочники;', 'КонецФункции'].join('\n') + '\n';
  const words = /Запрос|ТранзакцияАктивна|ПравоДоступа|ТекущаяДатаСеанса|Справочники/;
  const ordinary = { 'CommonModules/Общий.xml': cm({ Server: 'true', ExternalConnection: 'true', ClientOrdinaryApplication: 'true', ClientManagedApplication: 'false' }) };
  assert.deepEqual(check('CommonModules/Общий/Ext/Module.bsl', text, ordinary).filter((e) => words.test(e[1])), []);
  // A module of the managed client as well is compiled by the thin client: the same words fail there.
  const managed = { 'CommonModules/ОбщийКлиент.xml': cm({ Server: 'true', ClientManagedApplication: 'true', ClientOrdinaryApplication: 'true' }) };
  const errs = check('CommonModules/ОбщийКлиент/Ext/Module.bsl', text, managed).map((e) => e[1]);
  for (const re of [/Тип не определен \(Запрос\)/, /не определена \(ТранзакцияАктивна\)/, /не определена \(ПравоДоступа\)/, /не определена \(ТекущаяДатаСеанса\)/, /Переменная не определена \(Справочники\)/]) assert.ok(errs.some((m) => re.test(m)), String(re));
});

test('a YAxUnit test without the engine in context says where ЮТест comes from; another module keeps the plain message', () => {
  const tests = ['Процедура ИсполняемыеСценарии() Экспорт', '\tЮТТесты.ДобавитьТест("Сумма");', 'КонецПроцедуры',
    'Процедура Сумма() Экспорт', '\tЮТест.ОжидаетЧто(1).Равно(1);', 'КонецПроцедуры'].join('\n');
  const messages = check('CommonModules/тст_Сумма/Ext/Module.bsl', tests).map((e) => e[1]);
  assert.equal(messages.length, 2, JSON.stringify(messages));
  for (const m of messages) assert.match(m, /^Переменная не определена \(ЮТ(Тесты|ест)\): модули движка YAxUnit не в контексте проверки/);
  assert.deepEqual(check('CommonModules/Общий/Ext/Module.bsl', 'Процедура А() Экспорт\n\tЮТест.Х();\nКонецПроцедуры').map((e) => e[1]), ['Переменная не определена (ЮТест)']);
});

test('a value of a system enumeration is one its chapter of the syntax helper lists', () => {
  const src = [
    'Функция Проверка(Значение) Экспорт',                                                   // 1
    '\tА = ВариантСтандартнойДатыНачала.НачалоЭтогоДня;',                                   // 2
    '\tБ = ВариантСтандартнойДатыНачала.ПроизвольнаяДата;',                                 // 3
    '\tВ = ВариантСтандартнойДатыНачала.Произвольная;',                                     // 4
    '\tГ = ВидДвиженияНакопления.Приходд;',                                                 // 5
    '\tД = AccumulationRecordType.Receipt;',                                                // 6
    '\tВозврат Значение.Вариант = ВариантСтандартнойДатыНачала.Произвольная;',              // 7
    'КонецФункции',
    // The ranges of the help one by one; the style items are the configuration's.
    'Процедура Клавиши()',                                                                  // 9
    '\tА = Клавиша.A; Б = Клавиша._1; В = Клавиша.F12; Г = Клавиша.Num0; Д = Клавиша.F13;', // 10
    '\tЕ = ЦветаСтиля.ЦветКонфигурации; Ж = AccumulationRecordType.Receiptt;',              // 11
    'КонецПроцедуры',
  ].join('\n');
  assert.deepEqual(check('CommonModules/Общий/Ext/Module.bsl', src), [
    [4, 'Поле объекта не обнаружено (Произвольная)', 'runtime', 'platform'],
    [5, 'Поле объекта не обнаружено (Приходд)', 'runtime', 'platform'],
    [7, 'Поле объекта не обнаружено (Произвольная)', 'runtime', 'platform'],
    [10, 'Поле объекта не обнаружено (F13)', 'runtime', 'platform'],
    [11, 'Поле объекта не обнаружено (Receiptt)', 'runtime', 'platform'],
  ]);
});

// Measured on 8.3.27 (2026-12-13) with an extension of a module a case: which interceptors of one method the
// platform refuses («Несовместимые описания расширения метода»), keeping only the first one.
test('interceptors of one method the platform does not take together', () => {
  const K = { b: 'Перед', a: 'После', i: 'Вместо', c: 'ИзменениеИКонтроль' };
  const hook = (k, n, name = 'М') => `&${K[k] || k}("${name}")\nПроцедура П_М${n}(Лог)\n${k === 'i' ? '\tПродолжитьВызов(Лог);\n' : ''}КонецПроцедуры\n`;
  const rel = 'CommonModules/Общий/Ext/Module.bsl';
  const check = (text, { owner = 'Расш', flags = { Server: 'true' } } = {}) => {
    const base = { 'CommonModules/Общий.xml': cm(flags), [rel]: 'Процедура М(Лог) Экспорт\nКонецПроцедуры\nПроцедура Н(Лог) Экспорт\nКонецПроцедуры\n' };
    const idx = new ConfigIndex({ extensions: owner ? [owner] : [], commonModules: () => ['Общий'],
      read: (o, r) => (r === rel && o === owner ? text : o ? null : base[r] ?? null) });
    return staticCheck(idx, { rel, owner }).errors.filter((e) => /Несовместимые описания/.test(e.message));
  };
  for (const [kinds, lines] of Object.entries({ b: 0, bb: 2, aa: 2, ii: 2, cc: 2, bi: 2, ai: 2, bai: 3, ba: 0, bc: 0, ac: 0, ic: 0 })) {
    const errors = check([...kinds].map((k, n) => hook(k, n)).join('\n'));
    assert.equal(errors.length, lines, kinds);
    for (const e of errors) { assert.equal(e.kind, 'compile'); assert.equal(e.certain, true); }
  }
  // A method's name in another case, the English word of the annotation; two methods do not clash.
  assert.equal(check(hook('b', 1) + hook('b', 2, 'м')).length, 2);
  assert.equal(check(hook('b', 1) + hook('Before', 2)).length, 2);
  assert.equal(check(hook('b', 1) + hook('b', 2, 'Н')).length, 0);
  // Of two compilations: the second interceptor exists only on the client.
  const split = hook('b', 1) + '#Если ТонкийКлиент Тогда\n' + hook('b', 2) + '#КонецЕсли\n';
  assert.equal(check(split).length, 0);
  assert.equal(check(split, { flags: { Server: 'true', ClientManagedApplication: 'true' } }).length, 2);
  // Commented out; and an extension checked without its configuration.
  assert.equal(check(hook('b', 1) + hook('b', 2).replace(/^/gm, '//')).length, 0);
  const alone = check(hook('b', 1) + hook('b', 2), { owner: '' });
  assert.deepEqual(alone.map((e) => e.line), [2, 5]);
  assert.match(alone[0].message, /&Перед\("М"\) и &Перед\("М"\) \(строка 5\)/);
});
