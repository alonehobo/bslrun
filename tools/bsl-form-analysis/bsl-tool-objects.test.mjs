// Objects of reports and data processors made by the code, declension of Russian names and phrases, references where a
// string stands, and what the print forms of a working configuration asked of the values of a cell. Made-up data; the
// expected values were recorded in 1C 8.3.27 (2027-01-02).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openCode, run } from '../bslrun/api.mjs';
import { declined } from './bsl-declension.mjs';

const roots = [];
after(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });
function config(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tool-objects-'));
  roots.push(root);
  for (const [name, text] of Object.entries(files)) { const f = path.join(root, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }
  return root;
}
const md = (kind, name, props = '', rest = '') => `<MetaDataObject><${kind} uuid="1"><Properties><Name>${name}</Name>${props}</Properties>${rest}</${kind}></MetaDataObject>`;
const attr = (name, type) => `<Attribute uuid="2"><Properties><Name>${name}</Name><Type><v8:Type>${type}</v8:Type></Type></Properties></Attribute>`;
const SCHEME = `<?xml version="1.0" encoding="UTF-8"?>
<DataCompositionSchema xmlns="http://v8.1c.ru/8.1/data-composition-system/schema" xmlns:dcscor="http://v8.1c.ru/8.1/data-composition-system/core" xmlns:dcsset="http://v8.1c.ru/8.1/data-composition-system/settings" xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dataSource><name>И</name><dataSourceType>Local</dataSourceType></dataSource>
<dataSet xsi:type="DataSetQuery"><name>Н</name><field xsi:type="DataSetFieldField"><dataPath>Товар</dataPath><field>Товар</field></field><dataSource>И</dataSource><query>ВЫБРАТЬ "Чай" КАК Товар</query></dataSet>
<settingsVariant><dcsset:name>Основной</dcsset:name><dcsset:settings><dcsset:selection><dcsset:item xsi:type="dcsset:SelectedItemField"><dcsset:field>Товар</dcsset:field></dcsset:item></dcsset:selection>
<dcsset:item xsi:type="dcsset:StructureItemGroup"><dcsset:selection><dcsset:item xsi:type="dcsset:SelectedItemAuto"/></dcsset:selection></dcsset:item></dcsset:settings></settingsVariant>
</DataCompositionSchema>`;
const ID = '11111111-1111-4111-8111-111111111111', BASE = config({
  'Configuration.xml': md('Configuration', 'К', '', '<ChildObjects><Report>Продажи</Report><DataProcessor>Печать</DataProcessor><Catalog>Люди</Catalog></ChildObjects>'),
  'Reports/Продажи.xml': md('Report', 'Продажи', '<MainDataCompositionSchema>Report.Продажи.Template.Схема</MainDataCompositionSchema>', `<ChildObjects>${attr('Год', 'xs:decimal')}<Template>Схема</Template></ChildObjects>`),
  'Reports/Продажи/Templates/Схема.xml': md('Template', 'Схема', '<TemplateType>DataCompositionSchema</TemplateType>'),
  'Reports/Продажи/Templates/Схема/Ext/Template.xml': SCHEME,
  'Reports/Продажи/Ext/ObjectModule.bsl': `Функция Полей() Экспорт
	Возврат КомпоновщикНастроек.Настройки.Выбор.Элементы.Количество() + Год;
КонецФункции
Процедура ПриКомпоновкеРезультата(ДокументРезультат, ДанныеРасшифровки, СтандартнаяОбработка)
	Если Год = 1 Тогда
		СтандартнаяОбработка = Ложь;
		ДокументРезультат.Область(1, 1).Текст = "сам";
	КонецЕсли;
КонецПроцедуры`,
  'DataProcessors/Печать.xml': md('DataProcessor', 'Печать', '', `<ChildObjects>${attr('Копий', 'xs:decimal')}</ChildObjects>`),
  'DataProcessors/Печать/Ext/ObjectModule.bsl': 'Функция Удвоить() Экспорт\n\tКопий = Копий * 2;\n\tВозврат ЭтотОбъект.Копий;\nКонецФункции',
  'Catalogs/Люди.xml': md('Catalog', 'Люди', '<DescriptionLength>50</DescriptionLength>', `<ChildObjects>${attr('Закрыт', 'xs:boolean')}</ChildObjects>`),
});
const PERSON = 'Справочники.Люди.' + ID, MOCKS = { emptyTables: true, tables: { 'Справочник.Люди': [{ Ссылка: PERSON, Наименование: 'Огурцов Пётр Ильич', Код: '1', ПометкаУдаления: false }] } };
const calc = (body, mocks = MOCKS) => run(openCode(`Функция Ф(Ч) Экспорт\n${body}\nКонецФункции`, { base: BASE }), { method: 'Ф', args: { Ч: PERSON }, mocks });
const gives = (body, want, mocks) => { const r = calc(body, mocks); assert.equal(r.value.text ?? r.value.display, want, body + ' ' + JSON.stringify(r.error || r.questions)); return r; };

test('a report made by the code has its scheme, the composer with the first variant and the methods of its module', () => {
  gives('О = Отчеты.Продажи.Создать(); Возврат Строка(ТипЗнч(О.СхемаКомпоновкиДанных)) + О.СхемаКомпоновкиДанных.ВариантыНастроек[0].Имя;', 'Схема компоновки данныхОсновной');
  gives('О = Отчеты.Продажи.Создать(); О.Год = 5; Возврат О.Полей();', '6');
  gives('О = Отчеты.Продажи.Создать(); Возврат О.СхемаКомпоновкиДанных = О.СхемаКомпоновкиДанных;', 'Истина');
  gives('О = Отчеты.Продажи.Создать(); Возврат О.ЭтотОбъект = О;', 'Истина');
  gives('О = Отчеты.Продажи.Создать(); Возврат Строка(ТипЗнч(О.ПолучитьМакет("Схема")));', 'Схема компоновки данных');
});

test('СкомпоноватьРезультат runs ПриКомпоновкеРезультата and composes the scheme when it leaves the standard processing', () => {
  gives('О = Отчеты.Продажи.Создать(); Д = Новый ТабличныйДокумент; О.СкомпоноватьРезультат(Д); Возврат Д.Область(1, 1).Текст + Д.Область(2, 1).Текст;', 'ТоварЧай');
  gives('О = Отчеты.Продажи.Создать(); О.Год = 1; Д = Новый ТабличныйДокумент; О.СкомпоноватьРезультат(Д); Возврат Д.Область(1, 1).Текст + Д.ВысотаТаблицы;', 'сам1');
});

test('a data processor made by the code runs the methods of its module over its own attributes', () => {
  gives('О = Обработки.Печать.Создать(); О.Копий = 4; Д = Обработки.Печать.Создать(); Возврат "" + О.Удвоить() + О.Копий + ТипЗнч(Д.Копий) + Д.Копий;', '88Число0');
});

test('a reference stands for its presentation in the functions of strings', () => {
  gives('Возврат КодСимвола(Ч, 1) - 1000;', '54');
  gives('Возврат ТРег(Ч) + СтрЧислоВхождений(Ч, "о");', 'Огурцов Пётр Ильич1');
  const r = gives('Возврат ПолучитьСклоненияСтроки(Ч, "Л=ru_RU", "ПД=Родительный")[0];', 'Огурцова Петра Ильича');
  assert.ok(r.effects.some((e) => e.kind === 'assumed' && /Склонение/.test(e.text)));
});

test('Russian declension by rules; what they are not sure of is not guessed', () => {
  const is = (text, name, want, sex) => assert.equal(declined(text, name, sex), want, text);
  is('Иванов Иван Иванович', 'Дательный', 'Иванову Ивану Ивановичу');
  is('Петрова Анна Сергеевна', 'Родительный', 'Петровой Анны Сергеевны');
  is('Ведущий бухгалтер по заработной плате', 'Родительный', 'Ведущего бухгалтера по заработной плате');
  is('Водитель-оператор', 'Творительный', 'Водителем-оператором');
  is('Основное место работы', 'Родительный', 'Основного места работы');
});

test('a field the data do not hold is not asked for when the other side of И decides', () => {
  const other = PERSON.replace(/1/g, '2'), tables = { 'Справочник.Люди': [{ Ссылка: PERSON, Код: '1', Закрыт: false }, { Ссылка: other, Код: '2' }] };
  const read = { rows: [{ table: 'справочники.люди', kind: 'rows', conds: [], cut: true, fields: ['ссылка', 'код'] }], some: { 'справочники.люди': ['ссылка', 'код'] } };
  const text = (q) => `З = Новый Запрос("ВЫБРАТЬ Т.Ссылка КАК С ИЗ Справочник.Люди КАК Т ГДЕ ${q}"); Возврат З.Выполнить().Выгрузить().Количество();`;
  gives(text('НЕ Т.Закрыт И Т.Код = ""1""'), '1', { tables, emptyTables: true, $read: read });
  assert.equal(calc(text('НЕ Т.Закрыт И Т.Код = ""2""'), { tables, emptyTables: true, $read: read }).status, 'needs-answers');
});

test('an item removed under a condition nobody knows is no longer surely there', () => {
  const r = calc('М = СтрРазделить("а,б,в", ","); С = Новый Соответствие; Если ПолучитьФункциональнуюОпцию("Нечто") Тогда М.Удалить(0); КонецЕсли; Возврат М.Количество();');
  assert.equal(r.value.kind, 'unknown');
});

test('a cell that is a parameter shows neither zero nor an empty date without a format; within a text they are shown', () => {
  const check = (fill, text, value, fmt, want) => { const body = `Д = Новый ТабличныйДокумент; О = Д.Область(1, 1); О.Заполнение = ТипЗаполненияОбластиТабличногоДокумента.${fill}; ${fill === 'Параметр' ? 'О.Параметр = "А"' : `О.Текст = "${text}"`}; ${fmt ? `О.Формат = "${fmt}";` : ''} М = Д.ПолучитьОбласть(1, 1, 1, 1); М.Параметры.А = ${value}; Р = Новый ТабличныйДокумент; Р.Вывести(М); Возврат "<" + Р.Область(1, 1).Текст + ">";`; gives(body, want); };
  check('Параметр', '', '0', '', '<>');
  check('Параметр', '', '0', 'ЧН=0', '<0>');
  check('Параметр', '', "'00010101'", '', '<>');
  check('Шаблон', '[А]!', '0', '', '<0!>');
});

test('the page of a spreadsheet document: the size by its name, the width and the height of its own', () => {
  const page = (body) => `Д = Новый ТабличныйДокумент; ${body} Возврат "" + Д.ВысотаСтраницы + "/" + Д.ШиринаСтраницы;`;
  gives(page(''), '297/210');
  gives(page('Д.РазмерСтраницы = "A3";'), '420/297');
  gives(page('Д.РазмерСтраницы = "A5";'), '210/148');
  gives(page('Д.ОриентацияСтраницы = ОриентацияСтраницы.Ландшафт;'), '297/210');
  gives(page('Д.РазмерСтраницы = "Custom"; Д.ВысотаСтраницы = 100; Д.ШиринаСтраницы = 80;'), '100/80');
});
