// The functions of the composition language in the resources and the calculated fields of a report, against the documents
// 1C 8.5.4 put out by the same code (bsl-dcs-functions.1c.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openCode, run } from '../bslrun/api.mjs';

const R = JSON.parse(fs.readFileSync(new URL('./bsl-dcs-functions.1c.json', import.meta.url), 'utf8'));
const whole = (code) => { for (let i = 0; i < 5; i++) code = code.replace(/‹(\w+)›/g, (_, n) => R.parts[n]); return code; };
const plain = (t) => String(t).replace(/\u00a0/g, ' ').replace(/\r\n/g, '\n');
function put(code, base = '') {
  let made = null;
  const text = 'Функция Т() Экспорт\nПерем Док; Результат = "";\nПопытка\n' + whole(code) + '\nИсключение\nРезультат = "ОШИБКА: " + ОписаниеОшибки();\nКонецПопытки;\nВозврат Результат;\nКонецФункции';
  const r = run(openCode(text, { base }), { method: 'Т', view: (a, v) => { made = v; return ''; } });
  return { r, text: made && made.k === 'str' ? plain(made.v) : null };
}

test('a report has the numbers and the words 1C counts by the same expressions', () => {
  for (const [name, c] of Object.entries(R.cases)) {
    const { r, text } = put(c.code);
    assert.equal(r.status, 'done', name + ': ' + JSON.stringify([r.error, r.not_supported, r.questions]));
    assert.equal(text, c.text, name);
  }
});

test('a function that is not counted is named', () => {
  for (const [name, c] of Object.entries(R.refused)) {
    const { r } = put(c.code);
    assert.equal((r.not_supported || [])[0], 'отчёт СКД: ' + c.why, name);
  }
});

test('«ОбщийИтог» is the total of the group above, not that of the report', () => {
  const lines = R.cases.e_oi3_g.text.split('\n').map((l) => l.split('|'));
  assert.deepEqual(lines.filter((l) => l[0] === 'Альфа' || l[0] === 'Д2').map((l) => l[2]).slice(0, 2), ['1 482,375', '390,5']);
});

test('functions of common modules are called when the processor is allowed to', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-functions-'));
  try {
    const file = (name, text) => { fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); fs.writeFileSync(path.join(root, name), text); };
    file('Configuration.xml', '<MetaDataObject><Configuration><Properties><Name>К</Name></Properties><ChildObjects><CommonModule>Слова</CommonModule></ChildObjects></Configuration></MetaDataObject>');
    file('CommonModules/Слова.xml', '<MetaDataObject><CommonModule><Properties><Name>Слова</Name><Server>true</Server></Properties></CommonModule></MetaDataObject>');
    file('CommonModules/Слова/Ext/Module.bsl', 'Функция Имя(А, Б) Экспорт\n\tВозврат Строка(А) + ": " + Строка(Б);\nКонецФункции\nФункция Своя() \n\tВозврат 1;\nКонецФункции\n');
    const report = (expr, allowed) => put(R.cases.y_4_kd.code.replace(/П\.Выражение = "Склад"/, () => 'П.Выражение = "' + expr + '"').replace('‹run›', () => (allowed ? R.parts.run.replace('Внеш, ДР)', 'Внеш, ДР, Истина)') : '‹run›')), root);
    const code = R.cases.y_4_kd.code; assert.match(code, /П\.Выражение = "Склад"/);
    const last = (t) => t.split('\n').filter((l) => /^(Альфа|Бета|Вега|Итого)\|/.test(l)).map((l) => l.split('|')[2]);
    // A field outside the aggregates is that of the first record.
    assert.deepEqual(last(report('Слова.Имя(Контрагент, Сумма(Сумма))', true).text), ['Альфа: 390,5', 'Бета: 991,75', 'Вега: 100,125', 'Альфа: 1 482,375']);
    assert.match(report('Слова.Имя(1, 2)', false).text, /^ОШИБКА: .*Синтаксическая ошибка "Слова\.Имя"/s);
    assert.match(report('Слова.Своя()', true).text, /^ОШИБКА: .*Функция не найдена "Слова\.Своя"/s);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
