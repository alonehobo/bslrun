// Pictures of a spreadsheet document, УдалитьОбласть and ВставитьОбласть, the parameters by number, ПроверитьВывод, and what
// print forms ask of references and metadata: as 1C 8.3.27 left made-up templates (bsl-tabdoc-draw.1c.json, recorded 2027-01-02).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openModule, openCode, run } from '../bslrun/api.mjs';
import { lookXml } from './bsl-tabdoc-look.mjs';

const WANT = JSON.parse(fs.readFileSync(new URL('./bsl-tabdoc-draw.1c.json', import.meta.url), 'utf8'));
const roots = [];
after(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });
function config(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tabdoc-draw-'));
  roots.push(root);
  for (const [name, text] of Object.entries(files)) { const f = path.join(root, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }
  return root;
}
const md = (kind, name, props = '', rest = '') => `<MetaDataObject><${kind}><Properties><Name>${name}</Name>${props}</Properties>${rest}</${kind}></MetaDataObject>`;
const withTemplate = (template, module) => openModule(path.join(config({
  'Configuration.xml': md('Configuration', 'К', '', '<ChildObjects><CommonModule>П</CommonModule><CommonTemplate>М</CommonTemplate></ChildObjects>'),
  'CommonTemplates/М.xml': md('CommonTemplate', 'М', '<TemplateType>SpreadsheetDocument</TemplateType>'), 'CommonTemplates/М/Ext/Template.xml': template,
  'CommonModules/П.xml': md('CommonModule', 'П', '<Server>true</Server>'), 'CommonModules/П/Ext/Module.bsl': module,
}), 'CommonModules/П/Ext/Module.bsl'));
function result(module, method) {
  let value;
  const r = run(module, { method, view: (an, v) => { value = v; return ''; } });
  return { r, value };
}

// digest: a sheet as rows «number height set: column=text*», merges, pictures and names; * — the cell is filled.
function digest(xml) {
  const g = (d, k) => (new RegExp('<' + k + '>([^<]*)</').exec(d) || [0, ''])[1], all = (re, t) => [...t.matchAll(re)].map((m) => m[0]);
  const formats = all(/<format>[\s\S]*?<\/format>|<format\/>/g, xml.replace(/<format>\s*<v8:item>[\s\S]*?<\/format>/g, '')), of = (n) => (Number(n) ? formats[n - 1] : '');
  const size = (n, k) => (new RegExp('<' + k + '>(-?\\d+)').exec(of(n)) || [0, ''])[1], sets = new Map(), rows = [];
  for (const c of all(/<columns>[\s\S]*?<\/columns>/g, xml)) sets.set(g(c, 'id'), all(/<columnsItem>[\s\S]*?<\/columnsItem>/g, c).map((x) => [g(x, 'index'), size(g(x, 'formatIndex'), 'width')]).filter((x) => x[1] && x[1] !== '72').map((x) => x.join(':')).join(' '));
  for (const r of all(/<rowsItem>[\s\S]*?<\/rowsItem>/g, xml)) {
    const from = Number(g(r, 'index')), to = Number(g(r, 'indexTo') || from), body = r.slice(r.indexOf('<row>')), cells = [];
    let col = 0;
    for (const c of all(/<c>\s*(?:<i>\d+<\/i>\s*)?<c>[\s\S]*?<\/c>\s*<\/c>|<c>\s*(?:<i>\d+<\/i>\s*)?<c\/>\s*<\/c>/g, body)) {
      const i = /^<c>\s*<i>(\d+)/.exec(c);
      if (i) col = Number(i[1]);
      const text = g(c, 'v8:content'), fill = /FFCC00/i.test(of(g(c, 'f'))) ? '*' : '';
      if (text || fill) cells.push(col + 1 + '=' + text + fill);
      col++;
    }
    const head = /^<row>\s*(?:<columnsID>[^<]*<\/columnsID>\s*)?<formatIndex>(\d+)/.exec(body);
    for (let n = from; n <= to; n++) rows.push([n + 1, size(head && head[1], 'height') || '-', '[' + sets.get(g(r, 'columnsID')) + ']', ...cells].join(' '));
  }
  const merges = all(/<merge>[\s\S]*?<\/merge>/g, xml).map((m) => `${g(m, 'r')},${g(m, 'c')}+${g(m, 'h') || 0},${g(m, 'w') || 0}`).sort();
  return { rows, merges, drawn: drawings(xml) };
}
function drawings(xml) {
  const g = (d, k) => (new RegExp('<' + k + '>([^<]*)</').exec(d) || [0, ''])[1];
  return [...xml.matchAll(/<drawing>[\s\S]*?<\/drawing>/g)].map(([d]) => `${g(d, 'id')} ${g(d, 'beginRow')}+${g(d, 'beginRowOffset')}..${g(d, 'endRow')}+${g(d, 'endRowOffset')} ${g(d, 'beginColumn')}+${g(d, 'beginColumnOffset')}..${g(d, 'endColumn')}+${g(d, 'endColumnOffset')}`).sort();
}
// :digest

test('УдалитьОбласть and ВставитьОбласть leave rows, columns, merges, pictures and names as 1C does', () => {
  const { template, cases } = WANT.areas;
  const head = 'В = ТипСмещенияТабличногоДокумента.ПоВертикали; Г = ТипСмещенияТабличногоДокумента.ПоГоризонтали; Н = ТипСмещенияТабличногоДокумента.БезСмещения; Д = ПолучитьОбщийМакет("М"); Е = ПолучитьОбщийМакет("М");\n';
  const module = withTemplate(template, cases.map(([code], i) => `Функция Ф${i}() Экспорт\n${head}${code};\nВозврат Д;\nКонецФункции`).join('\n'));
  cases.forEach(([code, want], i) => {
    const { r, value } = result(module, 'Ф' + i);
    assert.equal(r.status, 'done', code + ': ' + JSON.stringify(r.questions));
    const names = [...value.state.get('names').v.map((x) => `${x.name} ${x.r1 || 0}-${x.r2 || 0},${x.c1 || 0}-${x.c2 || 0}`), ...value.state.get('dr').v.filter((x) => x.name).map((x) => x.name)].sort();
    assert.deepEqual({ ...digest(lookXml(value)), names }, want, code);
  });
});

test('pictures go with the areas they lie in, and the last one put out has the name', () => {
  const { template, code, docs, names } = WANT.pictures;
  const { r, value } = result(withTemplate(template, `Функция Ф() Экспорт\n${code}\nВозврат Док;\nКонецФункции`), 'Ф');
  assert.equal(r.status, 'done', JSON.stringify(r.questions));
  for (const [name, want] of Object.entries(docs)) {
    const doc = value.map.get(name).value;
    assert.deepEqual(drawings(lookXml(doc)), want, name);
    assert.deepEqual((doc.state.get('dr') || { v: [] }).v.filter((x) => x.name).map((x) => x.name + x.id).sort(), names[name], name);
  }
});

test('the parameters of a template by number, by name and in a loop', () => {
  const { r } = result(withTemplate(WANT.parameters.template, `Функция Ф() Экспорт\n${WANT.parameters.code}\nКонецФункции`), 'Ф');
  const own = run(withTemplate(WANT.parameters.template, `Функция Ф() Экспорт\n${WANT.parameters.code}\nКонецФункции`), { method: 'Ф' });
  assert.equal(r.status, 'done');
  assert.equal(own.value.text, WANT.parameters.text);
});

test('ПроверитьВывод tells where a page ends', () => {
  const code = (setting) => `Т = Новый ТабличныйДокумент; О = Новый ТабличныйДокумент; Для Сч = 1 По 10 Цикл О.Область(Сч, 1).Текст = "строка"; О.Область(Сч, 1).ВысотаСтроки = 12; КонецЦикла; ${setting}
Стр = ""; Для Сч = 1 По 16 Цикл Стр = Стр + ?(Т.ПроверитьВывод(О), "+", "-"); Т.Вывести(О); КонецЦикла; Возврат Стр;`;
  for (const [setting, want] of WANT.pages) {
    const r = run(openCode('Функция Ф() Экспорт\n' + code(setting) + '\nКонецФункции'), { method: 'Ф', view: () => '' });
    assert.equal(r.value.text, want, setting || 'as it is');
  }
  const r = run(openCode('Функция Ф() Экспорт\nТ = Новый ТабличныйДокумент; М = Новый Массив; Возврат Т.ПроверитьВывод(М);\nКонецФункции'), { method: 'Ф', view: () => '' });
  assert.equal(r.value.display, 'Истина');
});

test('a cell of a template: the value it holds, the bottom edge, a reference under a format of numbers', () => {
  const ns = 'xmlns="http://v8.1c.ru/8.2/data/spreadsheet" xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
  const template = `<document ${ns}><languageSettings><defaultLanguage>ru</defaultLanguage></languageSettings><columns><size>4</size></columns><rowsItem><index>0</index><row>
<c><c><f>1</f><v xsi:type="xs:string">5</v></c></c><c><c><f>1</f><v xsi:type="xs:dateTime">0001-01-01T00:00:00</v></c></c><c><c><f>1</f><v xsi:type="xs:dateTime">2026-09-29T09:05:00</v></c></c><c><c><f>2</f><parameter>Ставка</parameter></c></c></row></rowsItem>
<merge><r>0</r><c>0</c><w>1</w></merge><merge><r>-1</r><c>0</c><w>2</w></merge><templateMode>true</templateMode><height>1</height>
<font ref="style:TextFont" kind="StyleItem"/><format><font>0</font><picHorizontalAlignment>Center</picHorizontalAlignment></format><format><fillType>Parameter</fillType><format><v8:item><v8:lang>ru</v8:lang><v8:content>ЧДЦ=2</v8:content></v8:item></format></format></document>`;
  const { r, value } = result(withTemplate(template, 'Функция Ф() Экспорт\nД = ПолучитьОбщийМакет("М"); Д.Параметры.Ставка = Тип("Число"); Т = Новый ТабличныйДокумент; Т.Вывести(Д); Возврат Т;\nКонецФункции'), 'Ф');
  assert.equal(r.status, 'done');
  const xml = lookXml(value);
  assert.deepEqual([...xml.matchAll(/<v8:content>([^<]*)/g)].map((m) => m[1]), ['5', '29.09.2026 9:05:00', 'Число']);
  assert.doesNotMatch(xml, /verticalAlignment/, 'an alignment the template does not say is not made up');
  assert.match(xml, /<font ref="style:TextFont" kind="StyleItem"\/>/);
  assert.match(xml, /<picHorizontalAlignment>Center/);
  assert.match(xml, /<merge><r>0<\/r><c>0<\/c><h>0<\/h><w>1<\/w><\/merge>/, 'the merge of a cell is before that of whole columns');
});

const refs = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'].map((x) => 'Справочники.Группы.' + x);
const tables = { 'Справочник.Группы': refs.map((Ссылка, i) => ({ Ссылка, Наименование: 'Г' + i, Родитель: refs[i - 1] || 'Справочники.Группы.ПустаяСсылка', ЭтоГруппа: true, Код: String(i) })) };
const printed = () => config({
  'Configuration.xml': md('Configuration', 'К', '<ScriptVariant>Russian</ScriptVariant>', '<ChildObjects><Catalog>Группы</Catalog><DataProcessor>Форма</DataProcessor><CommonModule>ГенерацияШтрихкода</CommonModule><Enum>Виды</Enum></ChildObjects>'),
  'Catalogs/Группы.xml': md('Catalog', 'Группы', '<Hierarchical>true</Hierarchical><DescriptionLength>50</DescriptionLength><DefaultPresentation>AsDescription</DefaultPresentation>', '<ChildObjects><Attribute uuid="2"><Properties><Name>Макет</Name><Type><v8:Type>v8:ValueStorage</v8:Type></Type></Properties></Attribute></ChildObjects>'),
  'Enums/Виды.xml': md('Enum', 'Виды', '', '<ChildObjects><EnumValue uuid="1"><Properties><Name>Зерно</Name></Properties></EnumValue></ChildObjects>'),
  'DataProcessors/Форма.xml': md('DataProcessor', 'Форма', '<Synonym><v8:item><v8:lang>ru</v8:lang><v8:content>Печатная форма</v8:content></v8:item></Synonym>'),
  'DataProcessors/Форма/Ext/ObjectModule.bsl': 'Функция Имя() Экспорт\nВозврат ЭтотОбъект.Метаданные().Имя + " " + Метаданные().ПолноеИмя();\nКонецФункции',
  'CommonModules/ГенерацияШтрихкода.xml': md('CommonModule', 'ГенерацияШтрихкода', '<Server>true</Server>'),
  'CommonModules/ГенерацияШтрихкода/Ext/Module.bsl': 'Функция ИзображениеШтрихкода(П) Экспорт\nВозврат Новый COMОбъект("Штрихкод");\nКонецФункции',
});

test('references, metadata and selections as print forms use them', () => {
  const base = printed(), ask = (code, mocks = { tables }) => run(openCode('Функция Ф() Экспорт\n' + code + '\nКонецФункции', { base }), { method: 'Ф', mocks });
  const g = (i) => `Справочники.Группы.НайтиПоКоду("${i}")`, value = (code) => { const r = ask('Возврат ' + code + ';'); return r.error || r.value.display; };
  // Checked in 1C 8.3.27: the parents only, the reference itself is not under itself.
  assert.deepEqual([[2, 1], [2, 0], [2, 2], [0, 2]].map(([a, b]) => value(`${g(a)}.ПринадлежитЭлементу(${g(b)})`)), ['Да', 'Да', 'Нет', 'Нет'].map((x) => (x === 'Да' ? 'Истина' : 'Ложь')));
  assert.equal(value(`${g(2)}.Уровень()`), '2');
  assert.match(value('Справочники.Группы.ПустаяСсылка().Уровень()'), /Элемент не выбран!/);
  assert.equal(value('(Новый Массив = ПредопределенноеЗначение("Перечисление.Виды.Зерно"))'), 'Ложь');
  const empty = ask('З = Новый Запрос("ВЫБРАТЬ 1 КАК А ГДЕ ЛОЖЬ ИТОГИ ПО А"); В = З.Выполнить().Выбрать(ОбходРезультатаЗапроса.ПоГруппировкам); В.НайтиСледующий(Новый Структура("А", 1)); Возврат В.Выбрать().Количество();');
  assert.equal(empty.value.display, '0');
  const said = ask(`Сообщить(${g(1)}); Возврат 1;`);
  assert.deepEqual(said.effects.filter((e) => e.kind === 'message').map((e) => e.text), ['Г1']);
  assert.equal(run(openModule(path.join(base, 'DataProcessors/Форма/Ext/ObjectModule.bsl')), { method: 'Имя' }).value.text, 'Форма Обработка.Форма');
});

test('a reference whose row is not in the data is asked by name', () => {
  const r = run(openCode('Функция Ф(С) Экспорт\nВозврат "" + С;\nКонецФункции', { base: printed() }), { method: 'Ф', args: { С: refs[2] }, mocks: { tables: { 'Справочник.Группы': tables['Справочник.Группы'].slice(0, 1) } } });
  assert.equal(r.status, 'needs-answers');
  assert.deepEqual(r.questions.map((q) => [q.kind, q.name]), [['query-row', 'Справочник.Группы ' + refs[2].split('.').pop()]]);
});

test('an attribute its row has no value of is asked too', () => {
  const r = run(openCode('Функция Ф(С) Экспорт\nВозврат С.Макет.Получить();\nКонецФункции', { base: printed() }), { method: 'Ф', args: { С: refs[0] }, mocks: { tables } });
  assert.deepEqual(r.questions.filter((q) => q.kind === 'query-field').map((q) => q.name), ['Справочник.Группы.Макет']);
});

test('a barcode is a picture of the size asked, and the run says it is not a real one', () => {
  const r = run(openCode('Функция Ф() Экспорт\nР = ГенерацияШтрихкода.ИзображениеШтрихкода(Новый Структура("Ширина, Высота, ТипКода, Штрихкод", 120, 40, 16, "123")); Возврат "" + Р.Результат + " " + ТипЗнч(Р.Картинка);\nКонецФункции', { base: printed() }), { method: 'Ф', mocks: { tables } });
  assert.equal(r.value.text, 'Да Картинка');
  assert.ok(r.effects.some((e) => e.kind === 'assumed' && /условная картинка/.test(e.text)));
});
