// Synthetic programs as real 1C runs them (8.3.27, the toolkit's execute_code,
// 2026-10-06): every variable defined in the code, conditions, loops, Перейти,
// exceptions, collections, decimals. bsl-programs.1c.json holds each program
// and Строка(Результат) 1C gave; the interpreter must give the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ConfigIndex } from './config-index.mjs';
import { evaluateAt } from './query-from-code.mjs';

// What the interpreter does not do as 1C, with the reason.
const KNOWN_GAPS = {
  // Соответствие is walked in the order of its hash table, not of insertion.
  each4: 'map order', r2_eachmap: 'map order', r2_eachmap2: 'map order', r2_mapobj: 'map order',
  // 1C does not compile a read of a variable never assigned; the analysis reads Неопределено.
  r2_undefvar: 'compile error in 1C',
  // Для over strings and Булево: the platform's own conversions of the variable.
  r3_forstr: 'loop over strings', r3_forbool: 'loop over Булево',
  // ТРег of a digraph (ǆ is ǅ) and a text the toolkit masked.
  r3_upper: 'digraph title case',
  // ОписаниеОшибки names the module: the toolkit's code has none, the test's is ОбщийМодуль.М.
  r3_errnested: 'module name',
};

function run(code) {
  const body = 'Результат = Неопределено;\nПопытка\n' + code
    + '\nИсключение\nРезультат = "НЕПОЙМАНО: " + КраткоеПредставлениеОшибки(ИнформацияОбОшибке());\nКонецПопытки;\nВозврат Строка(Результат);';
  const files = {
    'Configuration.xml': '<Configuration><ChildObjects><CommonModule>М</CommonModule></ChildObjects></Configuration>',
    'CommonModules/М/Ext/Module.bsl': 'Функция Т() Экспорт\n' + body + '\nКонецФункции',
  };
  const index = new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : files[rel] ?? null), commonModules: () => ['М'] });
  const r = evaluateAt(index, { rel: 'CommonModules/М/Ext/Module.bsl', line: 1 });
  return r.kind === 'str' ? r.text : '<' + r.kind + '> ' + r.display;
}

test('synthetic programs give what 1C gives (bsl-programs.1c.json)', () => {
  const programs = JSON.parse(fs.readFileSync(new URL('./bsl-programs.1c.json', import.meta.url), 'utf8'));
  const nbsp = String.fromCharCode(160);
  const wrong = [];
  for (const [name, { code, want }] of Object.entries(programs)) {
    if (KNOWN_GAPS[name]) continue;
    const got = run(code).split(nbsp).join(' ');
    if (got !== want) wrong.push(name + ': ' + got.slice(0, 200) + ' (1C: ' + want.slice(0, 200) + ')');
  }
  assert.deepEqual(wrong, []);
});
