// What the reports of a real configuration have and the small recorded ones do not: each rule was seen in the document 1C 8.3.27 gives.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openCode, run } from '../bslrun/api.mjs';
import { lookXml } from './bsl-tabdoc-look.mjs';

const MD = '<?xml version="1.0" encoding="UTF-8"?><MetaDataObject xmlns="http://v8.1c.ru/8.3/MDClasses" xmlns:cfg="http://v8.1c.ru/8.1/data/enterprise/current-config" xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:xr="http://v8.1c.ru/8.3/xcf/readable" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="2.20">';
const words = (t) => `<v8:item><v8:lang>ru</v8:lang><v8:content>${t}</v8:content></v8:item>`, syn = (t) => `<Synonym>${words(t)}</Synonym>`;
const attribute = (name, title, type) => `<Attribute uuid="1"><Properties><Name>${name}</Name>${syn(title)}<Type><v8:Type>${type}</v8:Type></Type></Properties></Attribute>`;
const BASE = {
  'Configuration.xml': MD + '<Configuration uuid="1"><Properties><Name>База</Name></Properties><ChildObjects><Catalog>Товары</Catalog><Document>Заказ</Document><FunctionalOption>Серии</FunctionalOption></ChildObjects></Configuration></MetaDataObject>',
  'Catalogs/Товары.xml': MD + `<Catalog uuid="1"><Properties><Name>Товары</Name>${syn('Товары')}<CodeLength>9</CodeLength><DescriptionLength>50</DescriptionLength><DefaultPresentation>AsDescription</DefaultPresentation></Properties><ChildObjects>${attribute('ВесИОбъем', 'Вес и объём', 'xs:string')}${attribute('Серия', 'Серия', 'xs:string')}</ChildObjects></Catalog></MetaDataObject>`,
  'Documents/Заказ.xml': MD + `<Document uuid="1"><Properties><Name>Заказ</Name>${syn('Заказ')}<NumberLength>9</NumberLength></Properties><ChildObjects></ChildObjects></Document></MetaDataObject>`,
  'FunctionalOptions/Серии.xml': MD + `<FunctionalOption uuid="1"><Properties><Name>Серии</Name>${syn('Серии')}<Content><xr:Object>Catalog.Товары.Attribute.Серия</xr:Object></Content></Properties></FunctionalOption></MetaDataObject>`,
};
const at = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-reports-'));
for (const [name, text] of Object.entries(BASE)) { fs.mkdirSync(path.dirname(path.join(at, name)), { recursive: true }); fs.writeFileSync(path.join(at, name), text); }
test.after(() => fs.rmSync(at, { recursive: true, force: true }));

const CODE = `Функция Т(Текст) Экспорт
	Чт = Новый ЧтениеXML; Чт.УстановитьСтроку(Текст); Сх = СериализаторXDTO.ПрочитатьXML(Чт, Тип("СхемаКомпоновкиДанных"));
	КН = Новый КомпоновщикНастроекКомпоновкиДанных; КН.Инициализировать(Новый ИсточникДоступныхНастроекКомпоновкиДанных(Сх)); КН.ЗагрузитьНастройки(Сх.НастройкиПоУмолчанию);
	КМ = Новый КомпоновщикМакетаКомпоновкиДанных; Мак = КМ.Выполнить(Сх, КН.ПолучитьНастройки());
	Пр = Новый ПроцессорКомпоновкиДанных; Пр.Инициализировать(Мак); Док = Новый ТабличныйДокумент;
	Вы = Новый ПроцессорВыводаРезультатаКомпоновкиДанныхВТабличныйДокумент; Вы.УстановитьДокумент(Док); Вы.Вывести(Пр); Возврат Док;
КонецФункции`;
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const title = (t) => (t ? `<title xsi:type="v8:LocalStringType">${words(t)}</title>` : '');
const field = (name, more = '') => `<field xsi:type="DataSetFieldField"><dataPath>${name}</dataPath><field>${name}</field>${more}</field>`;
const set = (name, query, fields) => `<dataSet xsi:type="DataSetQuery"><name>${name}</name>${fields}<dataSource>И</dataSource><query>${esc(query)}</query></dataSet>`;
const total = (name, groups = []) => `<totalField><dataPath>${name}</dataPath><expression>Сумма(${name})</expression>${groups.map((g) => `<group>${g}</group>`).join('')}</totalField>`;
const look = (name, type, value) => `<dcscor:item xsi:type="dcsset:SettingsParameterValue"><dcscor:parameter>${name}</dcscor:parameter><dcscor:value xsi:type="${type}">${value}</dcscor:value></dcscor:item>`;
const chosen = (list) => `<dcsset:selection>${list.map((f) => `<dcsset:item xsi:type="dcsset:SelectedItemField"><dcsset:field>${f}</dcsset:field></dcsset:item>`).join('')}</dcsset:selection>`;
const AUTO = '<dcsset:order><dcsset:item xsi:type="dcsset:OrderItemAuto"/></dcsset:order><dcsset:selection><dcsset:item xsi:type="dcsset:SelectedItemAuto"/></dcsset:selection>';
const by = (f) => (f ? `<dcsset:groupItems><dcsset:item xsi:type="dcsset:GroupItemField"><dcsset:field>${f}</dcsset:field><dcsset:groupType>Items</dcsset:groupType><dcsset:periodAdditionType>None</dcsset:periodAdditionType></dcsset:item></dcsset:groupItems>` : '');
const group = (f, filter = '') => `<dcsset:item xsi:type="dcsset:StructureItemGroup">${by(f)}${filter}${AUTO}</dcsset:item>`;
const compare = (left, value, kind = 'Equal', type = 'xs:string') => `<dcsset:item xsi:type="dcsset:FilterItemComparison"><dcsset:left xsi:type="dcscor:Field">${left}</dcsset:left><dcsset:comparisonType>${kind}</dcsset:comparisonType><dcsset:right xsi:type="${type}">${value}</dcsset:right></dcsset:item>`;
const filterOf = (items) => `<dcsset:filter>${items}</dcsset:filter>`;
const scheme = (body, settings) => `<DataCompositionSchema xmlns="http://v8.1c.ru/8.1/data-composition-system/schema" xmlns:dcscom="http://v8.1c.ru/8.1/data-composition-system/common" xmlns:dcscor="http://v8.1c.ru/8.1/data-composition-system/core" xmlns:dcsset="http://v8.1c.ru/8.1/data-composition-system/settings" xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:v8ui="http://v8.1c.ru/8.1/data/ui" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dataSource><name>И</name><dataSourceType>Local</dataSourceType></dataSource>${body}<settingsVariant><dcsset:name>О</dcsset:name><dcsset:presentation xsi:type="xs:string">О</dcsset:presentation><dcsset:settings>${settings}</dcsset:settings></settingsVariant></DataCompositionSchema>`;
function report(body, settings, mocks = {}, full = false) {
  let doc = null;
  const r = run(openCode(CODE, { base: at }), { method: 'Т', args: { Текст: { $qfcTyped: 'string', value: scheme(body, settings) } }, mocks, view: (a, v) => { doc = v; return ''; } });
  if (full) return r;
  assert.equal(r.status, 'done', JSON.stringify([r.error, r.not_supported, r.questions]));
  const xml = lookXml(doc), formats = xml.match(/<format>[\s\S]*?<\/format>/g) || [], rows = [];
  for (const m of xml.matchAll(/<rowsItem>[\s\S]*?<\/rowsItem>/g)) {
    const row = { cells: [], h: null }, own = /<row>\s*<formatIndex>(\d+)/.exec(m[0]); let c = -1;
    if (own) row.h = Number((/<height>(-?\d+)/.exec(formats[own[1] - 1]) || [])[1] ?? NaN);
    for (const q of m[0].matchAll(/<c>(?:\s*<i>(\d+)<\/i>)?([\s\S]*?)<\/c>\s*(?=<c>|<\/row>|<i>)/g)) { c = q[1] ? Number(q[1]) : c + 1; row.cells[c] = { t: (/<v8:content>([\s\S]*?)<\/v8:content>/.exec(q[2]) || [, ''])[1].replace(/\u00a0/g, ' ').replace(/&quot;/g, '"'), f: formats[Number((/<f>(\d+)/.exec(q[2]) || [, 1])[1]) - 1] || '' }; }
    rows[Number(/<index>(\d+)/.exec(m[0])[1])] = row;
  }
  const width = [...xml.matchAll(/<columnsItem>\s*<index>(\d+)<\/index>[\s\S]*?<formatIndex>(\d+)/g)].map((m) => Number((/<width>(\d+)/.exec(formats[m[2] - 1]) || [])[1]));
  return { rows, width, text: rows.map((r) => (r ? r.cells.map((c) => (c ? c.t : '')).join('|') : '')).filter((t) => t.replace(/\|/g, '')) };
}
const table = (rows) => ({ tables: { 'РегистрСведений.Данные': rows } });

test('the widths of the columns come from the first hundred rows', () => {
  const made = (long) => report(set('Н', 'ВЫБРАТЬ Т.А ИЗ РегистрСведений.Данные КАК Т', field('А')), chosen(['А']) + group(''), table(Array.from({ length: 120 }, (_, i) => ({ 'А': 'Строка' + (i + 1 === long ? ' с длинным значением' : '') })))).width[0];
  assert.ok(made(99) > made(100) + 20);
  assert.equal(made(100), made(0));
});

test('a value of the list a parameter or a field may have is shown by its words, a group of conditions by its own', () => {
  const avail = (type, value, text) => `<availableValue><value xsi:type="${type}">${value}</value><presentation xsi:type="v8:LocalStringType">${words(text)}</presentation></availableValue>`;
  const number = '<valueType><v8:Type>xs:decimal</v8:Type><v8:NumberQualifiers><v8:Digits>10</v8:Digits><v8:FractionDigits>0</v8:FractionDigits><v8:AllowedSign>Any</v8:AllowedSign></v8:NumberQualifiers></valueType>';
  const r = report(set('Н', 'ВЫБРАТЬ Т.А, Т.С ИЗ РегистрСведений.Данные КАК Т', field('А') + field('С', avail('xs:decimal', 1, 'Открыт') + avail('xs:decimal', 2, 'Закрыт') + number))
    + `<parameter><name>Единицы</name>${title('Единицы')}${number}<value xsi:type="xs:decimal">1</value><useRestriction>false</useRestriction>${avail('xs:decimal', 0, 'Штуки')}${avail('xs:decimal', 1, 'Упаковки')}<use>Always</use></parameter>`,
    chosen(['А', 'С']) + filterOf(`<dcsset:item xsi:type="dcsset:FilterItemGroup"><dcsset:groupType>OrGroup</dcsset:groupType>${compare('А', 'Б')}${compare('А', 'В')}<dcsset:presentation xsi:type="v8:LocalStringType">${words('Только нужные')}</dcsset:presentation></dcsset:item>`) + group(''),
    table([{ 'А': 'Б', 'С': 1 }, { 'А': 'В', 'С': 2 }, { 'А': 'Г', 'С': 2 }]));
  assert.deepEqual(r.text, ['Параметры:|Единицы: Упаковки', 'Отбор:|Только нужные', 'А|С', 'Б|Открыт', 'В|Закрыт']);
});

test('a condition of a group on a field that is not its own picks the records', () => {
  const column = (kind) => `<dcsset:column>${by('К')}${filterOf(compare('Вид', kind))}${AUTO}</dcsset:column>`;
  const r = report(set('Н', 'ВЫБРАТЬ Т.А, Т.Вид, "х" КАК К, Т.С ИЗ РегистрСведений.Данные КАК Т', field('А') + field('Вид') + field('К') + field('С')) + total('С'),
    chosen(['С']) + `<dcsset:item xsi:type="dcsset:StructureItemTable">${column('один')}${column('два')}<dcsset:row>${by('А')}${AUTO}</dcsset:row></dcsset:item>`,
    table([{ 'А': 'Б', 'Вид': 'один', 'С': 1 }, { 'А': 'Б', 'Вид': 'два', 'С': 5 }]));
  assert.match(r.text.find((t) => t.startsWith('Б|')), /^Б\|1\|1\|5\|5$/);
});

test('{ГДЕ} written after the grouping goes before it, a parameter in {(&…)} takes the place of the one before', () => {
  const r = report(set('Н', 'ВЫБРАТЬ Т.А КАК А, СУММА(Т.С) КАК С ИЗ РегистрСведений.Данные.СрезПоследних(&Было {(&Дата)}) КАК Т СГРУППИРОВАТЬ ПО Т.А {ГДЕ Т.А}', field('А') + field('С'))
    + '<parameter><name>Дата</name><value xsi:type="xs:dateTime">2026-01-05T00:00:00</value><useRestriction>true</useRestriction></parameter>',
    chosen(['А', 'С']) + filterOf(compare('А', 'Б')) + group(''), { tables: { 'РегистрСведений.Данные.СрезПоследних': [{ 'А': 'Б', 'С': 1 }, { 'А': 'Б', 'С': 2 }, { 'А': 'В', 'С': 9 }] } });
  assert.equal(r.text.at(-1), 'Б|3');
});

test('the metadata give a title, the order of documents and what the options turn off', () => {
  const goods = 'Справочник.Товары.Т1', tables = { 'Справочник.Товары': [{ 'Ссылка': goods, 'Наименование': 'Кран', 'ВесИОбъем': '5', 'Серия': 'с1' }], 'Документ.Заказ': [{ 'Ссылка': 'Документ.Заказ.Д1', 'Дата': '05.02.2026 10:00:00', 'Номер': '1' }, { 'Ссылка': 'Документ.Заказ.Д2', 'Дата': '01.02.2026 10:00:00', 'Номер': '2' }] };
  const body = set('Н', 'ВЫБРАТЬ Т.Наименование КАК Имя, Т.ВесИОбъем, Т.Серия ИЗ Справочник.Товары КАК Т', field('Имя') + field('ВесИОбъем') + field('Серия')), settings = chosen(['Имя', 'Серия', 'ВесИОбъем']) + group('');
  assert.deepEqual(report(body, settings, { tables, options: { 'Серии': true } }).text[0], 'Имя|Серия|Вес и объём');
  assert.deepEqual(report(body, settings, { tables, options: { 'Серии': false } }).text[0], 'Имя|Вес и объём');
  const order = report(set('Н', 'ВЫБРАТЬ Т.Ссылка КАК Заказ ИЗ Документ.Заказ КАК Т', field('Заказ')), chosen(['Заказ']) + group('Заказ'), { tables });
  assert.deepEqual(order.text, ['Заказ', 'Заказ 2 от 01.02.2026 10:00:00', 'Заказ 1 от 05.02.2026 10:00:00']);
});

test('the greatest height is that of the whole row, a colour a condition could give leaves a negative number as it is', () => {
  const marks = `<appearance>${look('ВыделятьОтрицательные', 'xs:boolean', true)}${look('МаксимальнаяВысота', 'xs:decimal', 12)}</appearance>`;
  const condition = (on) => `<dcsset:conditionalAppearance><dcsset:item><dcsset:selection/>${filterOf(compare(on, 'нет такого'))}<dcsset:appearance>${look('ЦветТекста', 'v8ui:Color', 'web:Green')}</dcsset:appearance></dcsset:item></dcsset:conditionalAppearance>`;
  const made = (more) => report(set('Н', 'ВЫБРАТЬ Т.А, Т.С ИЗ РегистрСведений.Данные КАК Т', field('А') + field('С', marks)), chosen(['А', 'С']) + more + group(''), table([{ 'А': 'Б', 'С': -1 }])).rows.filter((r) => r && r.cells[0] && r.cells[0].t === 'Б')[0];
  assert.match(made('').cells[1].f, /NegativeTextColor/);
  assert.equal(made('').h, -48);
  assert.doesNotMatch(made(condition('А')).cells[1].f, /textColor/);
});

test('sets with no link between them give their records one after another', () => {
  const r = report(set('Н1', 'ВЫБРАТЬ Т.А ИЗ РегистрСведений.Данные КАК Т', field('А')) + set('Н2', 'ВЫБРАТЬ Т.С ИЗ РегистрСведений.Данные КАК Т', field('С')),
    chosen([]) + group('А') + group('С'), table([{ 'А': 'Б', 'С': 1 }, { 'А': 'В', 'С': 2 }]));
  assert.deepEqual(r.text, ['А', 'Б', 'В', 'С', '1', '2']);
});
