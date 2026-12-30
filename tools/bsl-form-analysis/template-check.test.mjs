// Spreadsheet templates the code reads: template names, areas, area parameters (template-check.mjs via staticCheck).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfigIndex } from './config-index.mjs';
import { staticCheck } from './static-check.mjs';

const SHEET = '<document xmlns="http://v8.1c.ru/8.2/data/spreadsheet" xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
  + '<rowsItem><index>0</index><row><c><c><f>1</f><tl><v8:item><v8:lang>ru</v8:lang><v8:content>№ [Номер]</v8:content></v8:item></tl></c></c></row></rowsItem>'
  + '<rowsItem><index>1</index><row><c><c><f>2</f><parameter>Итого</parameter></c></c></row></rowsItem>'
  + '<namedItem xsi:type="NamedItemCells"><name>Шапка</name><area><type>Rows</type><beginRow>0</beginRow><endRow>0</endRow><beginColumn>-1</beginColumn><endColumn>-1</endColumn></area></namedItem>'
  + '<namedItem xsi:type="NamedItemCells"><name>Подвал</name><area><type>Rows</type><beginRow>1</beginRow><endRow>1</endRow><beginColumn>-1</beginColumn><endColumn>-1</endColumn></area></namedItem>'
  + '<format><fillType>Template</fillType></format><format><fillType>Parameter</fillType></format></document>';

function check(code) {
  const files = {
    'Configuration.xml': '<Configuration><ChildObjects><Document>Заказ</Document></ChildObjects></Configuration>',
    'Documents/Заказ.xml': '<MetaDataObject><Document><Properties><Name>Заказ</Name></Properties><ChildObjects><Template>Печать</Template></ChildObjects></Document></MetaDataObject>',
    'Documents/Заказ/Templates/Печать.xml': '<MetaDataObject><Template><Properties><Name>Печать</Name><TemplateType>SpreadsheetDocument</TemplateType></Properties></Template></MetaDataObject>',
    'Documents/Заказ/Templates/Печать/Ext/Template.xml': SHEET,
    'Documents/Заказ/Ext/ManagerModule.bsl': code,
  };
  const index = new ConfigIndex({ extensions: [], read: (o, r) => (o ? null : files[r] ?? null), commonModules: () => [] });
  return staticCheck(index, { rel: 'Documents/Заказ/Ext/ManagerModule.bsl' }).errors.map((e) => e.line + ' ' + e.message + (e.certain ? '' : ' ?'));
}
const fn = (body) => 'Функция П(Ссылка) Экспорт\n\tТД = Новый ТабличныйДокумент;\n' + body + '\n\tВозврат ТД;\nКонецФункции\n';

test('a template, an area and a parameter the template lacks', () => {
  assert.deepEqual(check(fn('\tМ = ПолучитьМакет("Нет");\n\tМакет = ПолучитьМакет("Печать");\n\tО = Макет.ПолучитьОбласть("Шапк");\n\tП = Макет.ПолучитьОбласть("Подвал");\n\tП.Параметры.Номер = 1;\n\tП.Параметры.Сумма = 1;\n\tП.Параметры.Итого = 1;\n\tТД.Вывести(П);')), [
    '3 Макет "Нет" не найден у объекта Документ.Заказ',
    '5 Область "Шапк" не найдена в макете Печать',
    '7 Параметр Номер не найден в области Подвал макета Печать (он в области Шапка)',
    '8 Параметр Сумма не найден в области Подвал макета Печать',
  ]);
});

test('a parameter set nowhere in a method that sets the area\'s parameters by name: a warning', () => {
  assert.deepEqual(check(fn('\tМакет = ПолучитьМакет("Печать");\n\tО = Макет.ПолучитьОбласть("Шапка");\n\tТД.Вывести(О);')), ['4 Параметр области Шапка макета Печать не заполняется: Номер ?']);
});

test('not followed: an area variable assigned two areas, handed to a method, filled by Заполнить; areas by coordinates', () => {
  assert.deepEqual(check(fn('\tМакет = ПолучитьМакет("Печать");\n\tЕсли Ссылка = 1 Тогда\n\t\tО = Макет.ПолучитьОбласть("Шапка");\n\tИначе\n\t\tО = Макет.ПолучитьОбласть("Подвал");\n\tКонецЕсли;\n\tО.Параметры.Итого = 1;\n\tТД.Вывести(О);'
    + '\n\tА = Макет.ПолучитьОбласть("Подвал");\n\tЗаполнитьОбласть(А);\n\tА.Параметры.Номер = 1;\n\tБ = Макет.ПолучитьОбласть("Шапка");\n\tБ.Параметры.Заполнить(Ссылка);\n\tТД.Вывести(Б);\n\tТД.Вывести(Макет.ПолучитьОбласть("R1C1:R2C2"));')
    + 'Процедура ЗаполнитьОбласть(А)\n\tА = 1;\nКонецПроцедуры\n'), []);
});
