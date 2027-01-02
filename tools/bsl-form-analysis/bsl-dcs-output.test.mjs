// A report put into a spreadsheet document by code, against the documents 1C 8.5.4 made by the same code (bsl-dcs-output.1c.json,
// tables with groups across — bsl-dcs-tables.1c.json, hierarchy, added periods and the output parameters — bsl-dcs-settings.1c.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openCode, run } from '../bslrun/api.mjs';
import { lookXml } from './bsl-tabdoc-look.mjs';
import { sheetDigest } from './sheet-digest.mjs';

const recorded = (name) => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
const R = recorded('./bsl-dcs-output.1c.json'), TABLES = recorded('./bsl-dcs-tables.1c.json'), SETTINGS = recorded('./bsl-dcs-settings.1c.json');
const whole = (code, { parts } = R) => { for (let i = 0; i < 6; i++) code = code.replace(/‹(\w+)›/g, (_, n) => parts[n]); return code; };
const plain = (t) => String(t).replace(/\u00a0/g, ' ').replace(/\r\n/g, '\n');
// Runs the code of a case: its Результат and the document Док.
function put(code, options = {}, from = R) {
  let made = null;
  const text = 'Функция Т() Экспорт\nПерем Док; Результат = "";\n' + (from.before || '') + 'Попытка\n' + whole(code, from) + '\nИсключение\nРезультат = "ОШИБКА: " + ОписаниеОшибки();\nКонецПопытки;\nВозврат Новый Структура("Р, Д", Результат, Док);\nКонецФункции';
  const r = run(openCode(text, from.at ? { base: from.at } : {}), { ...(from.mocks ? { mocks: structuredClone(from.mocks) } : {}), method: 'Т', view: (a, v) => { made = v; return ''; }, ...options });
  const at = (k) => made && made.map && made.map.get(k) && made.map.get(k).value;
  return { r, text: at('р'), doc: at('д') };
}

// The catalogs with folders are a small configuration of their own.
SETTINGS.at = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-settings-'));
for (const [name, text] of Object.entries(SETTINGS.base)) { fs.mkdirSync(path.dirname(path.join(SETTINGS.at, name)), { recursive: true }); fs.writeFileSync(path.join(SETTINGS.at, name), text); }
test.after(() => fs.rmSync(SETTINGS.at, { recursive: true, force: true }));

for (const [what, set] of [['documents', R], ['tables with groups across', TABLES], ['hierarchy, periods and output parameters', SETTINGS]]) test(`the ${what} have the texts, looks, merges and widths 1C gives`, () => {
  for (const [name, c] of Object.entries(set.cases)) {
    const { r, text, doc } = put(c.code, {}, set);
    assert.equal(r.status, 'done', name + ': ' + JSON.stringify([r.error, r.not_supported, r.questions]));
    if (c.error) { assert.ok(text.v.startsWith('ОШИБКА: ') && text.v.includes(c.error), name + ': ' + text.v); continue; }
    assert.equal(plain(text.v), c.text, name);
    if (!c.sheet) continue;
    const got = sheetDigest(lookXml(doc)), want = c.sheet;
    assert.deepEqual(got.merges, want.merges, name + ': merges');
    assert.equal(got.rows.length, want.rows.length, name + ': rows');
    want.rows.forEach((cells, i) => {
      const own = new Map(got.rows[i]);
      for (const [at, look] of cells) if (set.looks[look]) assert.equal(got.looks[own.get(at)], set.looks[look], `${name}: look of row ${i}, column ${at}`);
    });
    if (c.widths === false) continue;
    let a, b;
    want.widths.forEach((w, i) => {
      a = got.widths[i] || a; b = w || b;
      if (w) for (const [at, width] of b) if (width) assert.ok(Math.abs((a.find((x) => x[0] === at) || [])[1] - width) <= 1, `${name}: width of column ${at} in row ${i}`);
    });
  }
});

// Hierarchy put into a value table or a tree: the numbers and levels of its records, orders, limits, records loose in a folder.
test('the collections of a hierarchy have the records 1C gives', () => {
  const made = recorded('./bsl-dcs-hierarchy.1c.json'), set = { ...SETTINGS, parts: made.parts };
  for (const [name, c] of Object.entries(made.cases)) assert.equal(plain(put(c.code, {}, set).text.v), c.want, name);
});

test('what is not put out is named, and the document is not given for a full one', () => {
  assert.ok(Object.keys(TABLES.refused).length);
  for (const [name, c] of Object.entries(TABLES.refused)) {
    const { r } = put(c.code, {}, TABLES);
    assert.equal(r.status, 'needs-answers', name);
    assert.deepEqual(r.not_supported, [c.why], name);
  }
});

const QUERY = '‹query_scheme›НД.Запрос = "ВЫБРАТЬ Т.Контрагент КАК Контрагент, Т.Сумма КАК Сумма ИЗ Документ.Счет КАК Т ГДЕ Т.Сумма > &Порог";'
  + 'Док = Новый ТабличныйДокумент; Внеш = Неопределено; МО = Неопределено; ДР = Новый ДанныеРасшифровкиКомпоновкиДанных; ‹query_settings›';
test('a report over a query takes the rows of the test tables and asks for the ones it lacks', () => {
  const tables = (name) => ({ mocks: { tables: { [name]: [{ 'Контрагент': 'А', 'Сумма': 5 }, { 'Контрагент': 'А', 'Сумма': 50 }, { 'Контрагент': 'Б', 'Сумма': 70 }] } } });
  const full = put(QUERY, tables('Документ.Счет'));
  assert.equal(full.r.status, 'done', JSON.stringify([full.r.error, full.r.not_supported, full.r.questions]));
  assert.equal(plain(full.text.v), 'Контрагент|Сумма\nА|50\nБ|70\nИтого|120\n');
  const lacks = put(QUERY, tables('Документ.Иное'));
  assert.equal(lacks.r.status, 'needs-answers');
  assert.ok(lacks.r.questions.some((q) => q.question === 'Таблица запроса: Документ.Счет'));
});

test('a parameter the settings do not name is set when it is always used, restricted or computed', () => {
  const value = (extra) => put('‹query_scheme›НД.Запрос = "ВЫБРАТЬ &Порог КАК Контрагент, 1 КАК Сумма";Док = Новый ТабличныйДокумент; ДР = Неопределено; ' + '‹query_settings›'.replace('‹query_settings›', whole('‹query_settings›').replace('П.Использование = ИспользованиеПараметраКомпоновкиДанных.Всегда;', extra))).text.v;
  assert.match(value(''), /Не задано значение параметра "Порог"/);
  for (const [extra, want] of [['П.Использование = ИспользованиеПараметраКомпоновкиДанных.Всегда;', '10'], ['П.ОграничениеИспользования = Истина;', '10'], ['П.Выражение = "5 + 6";', '11']]) assert.equal(value(extra).split('\n')[1], want + '|1', extra);
});

test('the expressions of a scheme know the filled value and the current date', () => {
  const value = (expr) => put('‹query_scheme›НД.Запрос = "ВЫБРАТЬ 5 КАК Контрагент, 1 КАК Иное"; Док = Новый ТабличныйДокумент; ДР = Неопределено; П = Сх.ВычисляемыеПоля.Добавить(); П.ПутьКДанным = "Сумма"; П.Выражение = "' + expr + '"; ' + whole('‹query_settings›').replace('П.Выражение = "Сумма(Сумма)"', 'П.Выражение = "Максимум(Сумма)"')).text.v.split('\n')[1];
  assert.equal(value('ЗначениеЗаполнено(1)'), '5|Да');
  assert.equal(value('ЗначениеЗаполнено(0)'), '5|Нет');
  assert.equal(value('ТекущаяДатаСеанса() > ДАТАВРЕМЯ(2020, 1, 1)'), '5|Да');
});

test('a standard period knows its days', () => {
  const r = run(openCode('Функция Т() Экспорт\nП = Новый СтандартныйПериод(Дата(2026, 1, 5), Дата(2026, 1, 7)); Возврат Формат(П.ДатаНачала, "ДФ=dd.MM.yyyy") + " " + П.ДатаОкончания + " " + П;\nКонецФункции'), { method: 'Т' });
  assert.equal(r.status, 'done');
  assert.equal(r.value.text, '05.01.2026 07.01.2026 23:59:59 05.01.2026 - 07.01.2026');
});
