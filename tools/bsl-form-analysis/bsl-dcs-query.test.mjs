// The query a report runs, against the one 1C 8.5.4 composes for the same settings (bsl-dcs-query.1c.json): which fields, optional
// joins and temporary tables stay. The sums 1C counts in the query itself, when no records are shown, are counted here after it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openCode, run } from '../bslrun/api.mjs';
import { ConfigIndex } from './config-index.mjs';
import { FormAnalyzer } from './form-interpreter.mjs';

const RECORDED = JSON.parse(fs.readFileSync(new URL('./bsl-dcs-query.1c.json', import.meta.url), 'utf8'));
const core = new FormAnalyzer(new ConfigIndex({ extensions: [], read: () => null, commonModules: () => [] }), '', {}).hostSide().sdbl();
let asked = null;
const plain = FormAnalyzer.prototype.hostSide;
FormAnalyzer.prototype.hostSide = function hostSide(...args) {
  const h = plain.apply(this, args);
  if (!h.watched) { h.watched = true; const go = h.runQuery; h.runQuery = (text, params) => { asked = text.v; return go(text, params); }; }
  return h;
};
const OUT = 'Док = Новый ТабличныйДокумент; КМ = Новый КомпоновщикМакетаКомпоновкиДанных; ПК = Новый ПроцессорКомпоновкиДанных; ПК.Инициализировать(КМ.Выполнить(Сх, Настр));'
  + ' ПВ = Новый ПроцессорВыводаРезультатаКомпоновкиДанныхВТабличныйДокумент; ПВ.УстановитьДокумент(Док); ПВ.Вывести(ПК);';
const put = (code, options = {}) => { asked = null; return run(openCode('Функция Т() Экспорт\n' + code.replace(/‹(p\d+)›/g, (_, n) => RECORDED.parts[n]) + OUT + ' Возврат Док;\nКонецФункции'), { method: 'Т', ...options }); };

// The names a filter's values get differ, so do the sums of the query itself.
const shape = (text) => core.parseSdbl(text).queries.filter((q) => q.fields).map((q) => [q, ...(q.unions || []).map((u) => u.statement)].map((s) => ({
  into: s.into, from: JSON.stringify(s.from).replace(/"params":\[(?:\{"type":"Literal","valueType":"null","value":null,"raw":""\},?)*\]/g, '"params":[]'), where: /ф_|"П"/.test(JSON.stringify(s.where || '')) ? true : s.where, top: s.top, index: s.indexBy, distinct: s.distinct,
  fields: s.fields.filter((f) => !/ПолеУпорядочивания/.test(f.alias || '')).map((f) => (/(Сумма|Максимум)$/.test(f.alias || '') || f.expression.type === 'Aggregate' ? f.expression.expression : f.expression)),
})));

test('the query keeps the fields, joins and temporary tables 1C keeps', () => {
  for (const [name, c] of Object.entries(RECORDED.cases)) {
    const r = put(c.code);
    assert.ok(asked, name + ': ' + JSON.stringify([r.status, r.error, r.not_supported]));
    // The parentheses and the date of a virtual table are written differently, they mean the same.
    const bare = (x) => JSON.stringify(shape(x)).replace(/,\\?"_parens\\?":true/g, '').replace(/\\?"name\\?":\\?"(Дт|П)\\?"/g, 'date');
    assert.equal(bare(asked), bare(c.query), name);
  }
});

test('an optional join multiplies the records only when a field of it is used', () => {
  const code = (fields) => 'Сх = Новый СхемаКомпоновкиДанных; Ист = Сх.ИсточникиДанных.Добавить(); Ист.Имя = "И"; Ист.ТипИсточникаДанных = "Local"; НД = Сх.НаборыДанных.Добавить(Тип("НаборДанныхЗапросСхемыКомпоновкиДанных")); НД.Имя = "Н"; НД.ИсточникДанных = "И"; '
    + 'НД.Запрос = "ВЫБРАТЬ Т.Имя КАК Имя, Т.Сумма КАК Сумма, Р.Цвет КАК Цвет ИЗ Документ.Счет КАК Т {ЛЕВОЕ СОЕДИНЕНИЕ Документ.Цвет КАК Р ПО Т.Имя = Р.Имя}"; П = Сх.ПоляИтога.Добавить(); П.ПутьКДанным = "Сумма"; П.Выражение = "Сумма(Сумма)"; '
    + 'Настр = Новый НастройкиКомпоновкиДанных; Г = Настр.Структура.Добавить(Тип("ГруппировкаКомпоновкиДанных")); '
    + fields.map((f) => `В = Г.Выбор.Элементы.Добавить(Тип("ВыбранноеПолеКомпоновкиДанных")); В.Поле = Новый ПолеКомпоновкиДанных("${f}"); `).join('')
    + fields.filter((f) => f !== 'Сумма').map((f) => `П = Г.ПоляГруппировки.Элементы.Добавить(Тип("ПолеГруппировкиКомпоновкиДанных")); П.Поле = Новый ПолеКомпоновкиДанных("${f}"); `).join('');
  const mocks = { tables: { 'Документ.Счет': [{ 'Имя': 'а', 'Сумма': 5 }], 'Документ.Цвет': [{ 'Имя': 'а', 'Цвет': 'красный' }, { 'Имя': 'а', 'Цвет': 'синий' }] } };
  const total = (fields) => { const r = put(code(fields), { mocks }); assert.equal(r.status, 'done', JSON.stringify([r.error, r.not_supported, r.questions])); return asked; };
  assert.ok(!/СОЕДИНЕНИЕ/.test(total(['Имя', 'Сумма'])));
  assert.ok(/ЛЕВОЕ СОЕДИНЕНИЕ/.test(total(['Имя', 'Цвет', 'Сумма'])));
});
