// «Вычислить значение» at a stop of the 1C debugger (2026-10-07): which of the
// method's questions the stopped frame answers — the value at the stop is the
// value where the method reads the question only when nothing between changes it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfigIndex } from './config-index.mjs';
import { evaluateAt } from './query-from-code.mjs';

const REL = 'Documents/Заказ/Ext/ManagerModule.bsl';
const run = (lines, job) => {
  const files = {
    'Configuration.xml': '<Configuration><ChildObjects><Document>Заказ</Document><CommonModule>Поля</CommonModule></ChildObjects></Configuration>',
    [REL]: lines.join('\n'),
  };
  const index = new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : files[rel] ?? null), commonModules: () => ['Поля'] });
  return evaluateAt(index, { rel: REL, ...job });
};
const answers = (r) => Object.fromEntries(r.debugStop.answers.map((a) => [a.question, a.expr]));
const skipped = (r) => r.debugStop.skipped.map((s) => s.question);

const TEXT = [
  'Функция Текст(Отбор, Режим) Экспорт',                 // 1
  '\tТ = "ВЫБРАТЬ Т.Ссылка ИЗ Документ.Заказ КАК Т";',    // 2
  '\tЕсли Режим = 1 Тогда',                              // 3
  '\t\tТ = Т + " ГДЕ Т.Склад = &Склад";',                // 4
  '\tКонецЕсли;',                                        // 5
  '\tДля Каждого Поле Из Отбор Цикл',                    // 6
  '\t\tТ = Т + " И " + Поле;',                           // 7
  '\tКонецЦикла;',                                       // 8
  '\tВозврат Т;',                                        // 9
  'КонецФункции'];
const LOOP = 'Сколько раз выполняется цикл: Для каждого Поле Из Отбор';

test('a stop before or after the reads answers the questions nothing in between changes', () => {
  for (const line of [2, 9]) {
    const r = run(TEXT, { line: 9, variable: 'Т', debugStop: { line } });
    assert.deepEqual(answers(r), { 'Режим = 1': 'Режим = 1', [LOOP]: 'Отбор.Количество()' }, 'stop at ' + line);
    // The loop's element changes every round: the stop shows one of them.
    assert.deepEqual(skipped(r), ['Поле']);
  }
});

test('a stop outside the method answers nothing', () => {
  const r = run(TEXT, { line: 9, variable: 'Т', debugStop: { line: 1 } });
  assert.match(r.debugStop.reason, /не в этом методе/);
  assert.deepEqual(r.debugStop.answers, []);
});

// The same reads with a statement between the stop (entry, line 2) and line 3.
const changed = (statement) => run([TEXT[0], TEXT[1], '\t' + statement, ...TEXT.slice(2)], { line: 10, variable: 'Т', debugStop: { line: 2 } });

test('what changes a question between the stop and its read keeps it a question', () => {
  // An assignment, a method that changes the object, a call given it.
  assert.ok(skipped(changed('Режим = Режим + 1;')).includes('Режим = 1'));
  assert.ok(skipped(changed('Отбор.Добавить("Склад");')).includes(LOOP));
  assert.ok(skipped(changed('Поля.Дополнить(Отбор);')).includes(LOOP));
  assert.ok(skipped(changed('Дополнить(Отбор);')).includes(LOOP));
  // Through a variable holding the same object.
  assert.ok(skipped(run([TEXT[0], '\tКопия = Отбор;', '\tКопия.Добавить(1);', ...TEXT.slice(1)], { line: 11, variable: 'Т', debugStop: { line: 2 } })).includes(LOOP));
  // Reading it, a method of the method's own object given it, a pure function: no change.
  for (const st of ['Сообщить(Отбор.Количество());', 'Запрос = Новый Запрос; Запрос.УстановитьПараметр("Отбор", Отбор);', 'Н = СтрДлина(Строка(Режим));']) {
    assert.deepEqual(Object.keys(answers(changed(st))).sort(), [LOOP, 'Режим = 1'].sort(), st);
  }
});

test('a parameter on entry is its value at the stop until the method changes it', () => {
  const lines = [
    'Функция Текст(Поле) Экспорт',          // 1
    '\tТ = "ВЫБРАТЬ " + Поле;',             // 2
    '\tИзменить(Поле);',                    // 3
    '\tВозврат Т;',                         // 4
    'КонецФункции'];
  const q = 'Значение параметра на входе: Поле';
  assert.deepEqual(answers(run(lines, { line: 4, variable: 'Т', debugStop: { line: 2 } })), { [q]: 'Поле' });
  // A procedure given it may change it: the value at line 4 is not the one on entry.
  assert.deepEqual(skipped(run(lines, { line: 4, variable: 'Т', debugStop: { line: 4 } })), [q]);
});

test('a call in a question is marked: it is evaluated only when the user allows calls', () => {
  const lines = [
    'Функция Текст() Экспорт',                  // 1
    '\tТ = "ВЫБРАТЬ " + Поля.Список();',        // 2
    '\tЕсли ЗначениеЗаполнено(Т) Тогда',        // 3
    '\tКонецЕсли;',                             // 4
    '\tВозврат Т;',                             // 5
    'КонецФункции'];
  const r = run(lines, { line: 5, variable: 'Т', debugStop: { line: 2 } });
  assert.deepEqual(r.debugStop.answers.map((a) => [a.question, a.calls]), [['Поля.Список()', true]]);
});

test('the target itself: an expression of the stop\'s statement, a variable after its line', () => {
  const direct = (job, line) => run(TEXT, { ...job, debugStop: { line, only: true } }).debugStop.direct;
  assert.deepEqual(direct({ line: 4, expression: 'Т + " ГДЕ Т.Склад = &Склад"' }, 4), { expr: 'Т + " ГДЕ Т.Склад = &Склад"', calls: false, kind: 'expression' });
  assert.equal(direct({ line: 4, expression: 'Т + " ГДЕ Т.Склад = &Склад"' }, 3), null);
  // The variable after line 2: the next statement of its block; at line 2 itself a step runs it.
  assert.deepEqual(direct({ line: 2, variable: 'Т' }, 3), { expr: 'Т', calls: false, kind: 'variable' });
  assert.deepEqual(direct({ line: 2, variable: 'Т' }, 2), { step: true, kind: 'variable', name: 'Т' });
  // The branch between assigns it; Возврат does not change it.
  assert.equal(direct({ line: 2, variable: 'Т' }, 6), null);
  assert.deepEqual(direct({ line: 9, variable: 'Т' }, 9), { expr: 'Т', calls: false, kind: 'variable' });
  // After a step from the variable's line the stop may be anywhere (КонецЕсли): the line has run.
  const stepped = run(TEXT, { line: 4, variable: 'Т', debugStop: { line: 5, only: true, steppedFrom: 4 } }).debugStop.direct;
  assert.deepEqual(stepped, { expr: 'Т', calls: false, kind: 'variable' });
  assert.equal(run(TEXT, { line: 4, variable: 'Т', debugStop: { line: 5, only: true } }).debugStop.direct, null);
  // A branch statement: a step goes into it, not past it.
  assert.equal(direct({ line: 3, variable: 'Т' }, 3), null);
});
