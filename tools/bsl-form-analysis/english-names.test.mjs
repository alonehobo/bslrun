// Code and queries in English. What 1C recorded for the Russian code must come of the same code written over in English
// (english-code.mjs); the names of columns and the attributes by either name — as 1C 8.3.27 gave them, 2027-01-02.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openCode, run, checkStatic } from '../bslrun/api.mjs';
import { englishCode, englishQuery } from './english-code.mjs';

// The answers were recorded in 1C in this time zone.
process.env.TZ = 'Asia/Yekaterinburg';

const base = fileURLToPath(new URL('../bslrun/examples/src/cf', import.meta.url));
const recorded = (file) => JSON.parse(fs.readFileSync(new URL('./' + file, import.meta.url), 'utf8'));
const plain = (s) => String(s).replace(/\r\n?/g, '\n').replace(/[\u00a0\u202f]/g, ' ').replace(/[A-Z]:\\[^'|;]*?v8_[0-9A-F]+_\d+/g, 'TMP').replace(/v8_[0-9A-F]+_[0-9a-f]+/g, 'TMP').trim();
const textOf = (r) => (r.status === 'done' ? plain(r.value.text ?? r.value.display) : r.status + ' ' + (r.error || (r.questions || []).map((q) => q.question).join('; ')));
// An error names the member as the code does: «Метод объекта не обнаружен (Count)».
const unnamed = (s) => s.replace(/\([\p{L}\d_]+\)/gu, '()');

for (const file of ['bsl-edge', 'bsl-steps']) test('the recorded code in English gives what 1C gives (' + file + '.1c.json)', () => {
  const { serializer, cases } = recorded(file + '.1c.json'), lines = Object.keys(cases), wrong = [];
  const codes = lines.map((l, i) => `Функция Сл${i}()\nПопытка\n${/;\s*$/.test(l) ? l : 'Р = ' + l + ';'}\nВозврат Предст_(Р);\nИсключение\nВозврат "ОШИБКА " + КраткоеПредставлениеОшибки(ИнформацияОбОшибке());\nКонецПопытки;\nКонецФункции\n`).map((x) => englishCode(x));
  const code = openCode(serializer.join('\n') + '\n' + codes.join(''), { base: '' });
  lines.forEach((l, i) => {
    const got = textOf(run(code, { method: 'Сл' + i, generate: false, textLimit: 1e5 }));
    if (unnamed(got) !== unnamed(cases[l])) wrong.push(codes[i] + '  1C:  ' + cases[l] + '\n  run: ' + got);
  });
  assert.deepEqual(wrong, []);
  assert.ok(codes.filter((c) => /\.[A-Z][a-z]+[A-Z]?\w*/.test(c)).length > 200);
});

test('objects with a state in English give what 1C gives (bsl-host.1c.json)', () => {
  const wrong = [];
  for (const [name, { code, want, mocks }] of Object.entries(recorded('bsl-host.1c.json'))) {
    const body = englishCode('Функция Т() Экспорт\nРезультат = "";\nПопытка\n' + code + '\nИсключение\nРезультат = "ОШИБКА: " + КраткоеПредставлениеОшибки(ИнформацияОбОшибке());\nКонецПопытки;\n'
      + 'Возврат СтрЗаменить(СтрЗаменить(Строка(Результат), Символы.ПС, "¶"), Символы.ВК, "§");\nКонецФункции');
    const got = textOf(run(openCode(body, { base: '' }), { method: 'Т', mocks }));
    if (unnamed(got) !== unnamed(plain(want))) wrong.push(name + '\n  1C:  ' + want + '\n  run: ' + got);
  }
  assert.deepEqual(wrong, []);
});

test('queries of hierarchy, periods and tuples in English (query-run.1c.json)', () => {
  const { cases, mocks } = recorded('query-run.1c.json');
  for (const [name, c] of Object.entries(cases)) {
    const body = englishCode('Функция Т() Экспорт\nРезультат = "";\nПопытка\n' + c.code + '\nИсключение\nРезультат = "ОШИБКА: " + КраткоеПредставлениеОшибки(ИнформацияОбОшибке());\nКонецПопытки;\n'
      + 'Возврат СтрЗаменить(СтрЗаменить(Строка(Результат), Символы.ПС, "¶"), Символы.ВК, "§");\nКонецФункции', { queries: true });
    assert.equal(unnamed(textOf(run(openCode(body, { base: '' }), { method: 'Т', mocks: mocks[c.mocks] }))), unnamed(plain(c.want)), name);
  }
});

const A = 'Справочники.Клиенты.А';
const MOCKS = { 'in Russian': { tables: { 'Справочник.Клиенты': [{ Ссылка: A, Наименование: 'руб.', Код: '643', ПометкаУдаления: false }] } }, 'in English': { tables: { 'Catalog.Клиенты': [{ Ref: A, Description: 'руб.', Code: '643', DeletionMark: false }] } } };
const ask = (text) => 'З = New Query("' + text + '"); Р = ""; For Each К In З.Execute().Columns Do Р = Р + К.Name + ";"; EndDo;';
const row = (text) => 'З = New Query("' + text + '"); В = З.Execute().Select(); В.Next(); ';
const CASES = [
  // A column without AS is called by the Russian name.
  [ask('SELECT T.Ref, T.Ref.Description, T.Description AS D FROM Catalog.Клиенты AS T'), 'Ссылка;СсылкаНаименование;D;'],
  [ask('SELECT N.Ref FROM (SELECT T.Ref FROM Catalog.Клиенты AS T) AS N'), 'Ссылка;'],
  [ask('SELECT N.Ref FROM (SELECT T.Ref AS Ref FROM Catalog.Клиенты AS T) AS N'), 'Ref;'],
  [ask('SELECT T.Ref INTO TT FROM Catalog.Клиенты AS T;SELECT TT.Ref FROM TT AS TT'), 'Ссылка;'],
  [ask('SELECT Ref, Description FROM Catalog.Клиенты WHERE NOT DeletionMark GROUP BY Ref, Description ORDER BY Description'), 'Ссылка;Наименование;'],
  [ask('SELECT T.Ref AS Ref FROM Catalog.Клиенты AS T ORDER BY Ref'), 'Ref;'],
  [ask('SELECT T.Ref.Presentation, PRESENTATION(T.Ref), PRESENTATION(T.Ref.Code), VALUETYPE(T.Ref) FROM Catalog.Клиенты AS T'), 'СсылкаПредставление;СсылкаПредставление1;СсылкаКодПредставление;Поле1;'],
  // A selection takes either name, the row of an unloaded table only that of its column.
  [row('SELECT T.Ref FROM Catalog.Клиенты AS T') + 'Р = В.Ref.Description + В.Ссылка.Code + В["Ref"].Код;', 'руб.643643'],
  ['З = New Query("SELECT T.Ref FROM Catalog.Клиенты AS T"); Р = З.Execute().Unload()[0].Ref;', /^raised .*Поле объекта не обнаружено \(Ref\)$/],
  // FillPropertyValues knows the attribute by either name; a structure is filled only by its keys.
  ['Ф = New Structure("Description"); FillPropertyValues(Ф, Catalogs.Клиенты.FindByCode("643")); Р = Ф.Description;', 'руб.'],
  ['Ф = New Structure("Наименование"); FillPropertyValues(Ф, New Structure("Description", "zz")); Р = String(Ф.Наименование);', ''],
  ['О = Catalogs.Клиенты.CreateItem(); FillPropertyValues(О, New Structure("Description", "zz")); Р = О.Наименование + "|" + О.Description;', 'zz|zz'],
  [row('SELECT T.Ref, T.Description FROM Catalog.Клиенты AS T') + 'Ф = New Structure("Description,Наименование"); FillPropertyValues(Ф, В); Р = String(Ф.Description) + "|" + Ф.Наименование;', 'руб.|'],
  ['С = Catalogs.Клиенты.Select(); С.Next(); Р = С.Description + "|" + С.Ref.Code;', 'руб.|643'],
  ['О = Catalogs.Клиенты.FindByCode("643"); Р = О["Description"] + О.Metadata().Name;', 'руб.Клиенты'],
  ['О = Catalogs.Клиенты.FindByCode("643").GetObject(); О.Description = "Z"; О.Write(); Р = О.Ref.Наименование + О.IsNew();', 'ZНет'],
  ['М = Metadata.Catalogs.Клиенты.StandardAttributes; Р = М.Description.Name + М.Ref.Name;', 'НаименованиеСсылка'],
  ['Ф = New Structure("Ключ", 1); Р = Ф.Key;', /^raised .*Поле объекта не обнаружено \(Key\)$/],
  ['Ф = New Structure("Key", 1); For Each К In Ф Do Р = К.Key + К.Value; EndDo;', 'Key1'],
  ['Т = New ValueTable; Т.Columns.Add("Title"); С = Т.Add(); С.Title = 3; Р = С.Title;', '3'],
  ['Ч = New XMLReader; Ч.SetString("<a xmlns:q=""u""/>"); Ч.Read(); Р = String(Ч.NodeType = ТипУзлаXML.StartElement) + Ч.NodeType + Ч.LookupNamespaceURI("q");', 'ДаНачало элементаu'],
];
for (const [name, mocks] of Object.entries(MOCKS)) test('the standard attributes by either name, the data ' + name, () => {
  for (const [body, want] of CASES) {
    const got = textOf(run(openCode('Function T() Export\n' + body + '\nReturn Р;\nEndFunction', { base }), { method: 'T', mocks }));
    if (want instanceof RegExp) assert.match(got, want, body); else assert.equal(got, want, body);
  }
});

test('the virtual tables of registers and their fields in English', () => {
  const moves = [['2026-01-10', 'Приход', 10], ['2026-02-10', 'Расход', 4]].map(([d, k, n], i) => ({ Период: d, Регистратор: 'Документы.Заказ.Д' + i, НомерСтроки: 1, Активность: true, ВидДвижения: 'ВидДвиженияНакопления.' + k, Товар: 'А', Количество: n }));
  const files = { 'Configuration.xml': '<Configuration><ChildObjects><AccumulationRegister>Товары</AccumulationRegister></ChildObjects></Configuration>',
    'AccumulationRegisters/Товары.xml': '<MetaDataObject><AccumulationRegister uuid="1"><Properties><Name>Товары</Name><RegisterType>Balance</RegisterType></Properties><ChildObjects><Resource uuid="2"><Properties><Name>Количество</Name><Type><v8:Type>xs:decimal</v8:Type></Type></Properties></Resource><Dimension uuid="3"><Properties><Name>Товар</Name><Type><v8:Type>xs:string</v8:Type></Type></Properties></Dimension></ChildObjects></AccumulationRegister></MetaDataObject>' };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'english-'));
  try {
    for (const [f, t] of Object.entries(files)) { fs.mkdirSync(dir + '/' + f.replace(/[^/]*$/, ''), { recursive: true }); fs.writeFileSync(dir + '/' + f, t); }
    const go = (text) => textOf(run(openCode('Function T() Export\nЗ = New Query("' + text + '"); В = З.Execute().Select(); Р = ""; While В.Next() Do Р = Р + В.A + ";"; EndDo; Return Р;\nEndFunction', { base: dir }), { method: 'T', mocks: { tables: { 'AccumulationRegister.Товары': moves } } }));
    assert.equal(go('SELECT T.КоличествоBalance AS A FROM AccumulationRegister.Товары.Balance(, Товар = ""А"") AS T'), '6;');
    assert.equal(go('SELECT T.КоличествоReceipt AS A FROM AccumulationRegister.Товары.BalanceAndTurnovers AS T'), '10;');
    assert.equal(go('SELECT T.Количество AS A FROM AccumulationRegister.Товары AS T WHERE T.RecordType = VALUE(AccumulationRecordType.Expense) ORDER BY Period'), '4;');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the static check knows the English names', () => {
  const code = openCode('Procedure Z() Export\nM = New Map; For Each K In M Do Message(K.Key); EndDo; T = New ValueTable; T.Columns.Add("A"); T.Columns[0].Title = "x"; S = New SpreadsheetDocument; S.Area(1, 1).HorizontalAlign = HorizontalAlign.Center;\n'
    + 'Q = New Query("SELECT T.Ref, T.Description FROM Catalog.Клиенты AS T WHERE NOT T.DeletionMark"); R = Q.Execute().Select(); While R.Next() Do Message(R.Ref); EndDo;\nEndProcedure', { base });
  assert.deepEqual(checkStatic(code).errors, []);
});

test('the test aid writes a query over', () => {
  assert.equal(englishQuery('ВЫБРАТЬ Т.Ссылка КАК Ссылка ИЗ Справочник.Клиенты КАК Т ГДЕ НЕ Т.ПометкаУдаления'), 'SELECT Т.Ref AS Ссылка FROM Catalog.Клиенты AS Т WHERE NOT Т.DeletionMark');
});
