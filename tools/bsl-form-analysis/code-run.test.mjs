// check_code run (2026-10-10): a method run with the arguments and answers the
// caller gives; what the analysis cannot decide comes back as questions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfigIndex } from './config-index.mjs';
import { runMethod } from './code-run.mjs';
import { mountLoose, wrapFragment, LOOSE_REL } from './external-module.mjs';

const MODULE = [
  'Функция Сумма(А, Б) Экспорт',                          // 1
  '\tВозврат А + Б;',                                      // 2
  'КонецФункции',                                          // 3
  '',                                                      // 4
  'Функция Скидка(Сумма, Клиент) Экспорт',                 // 5
  '\tЕсли Справка.Постоянный(Клиент) Тогда',               // 6
  '\t\tПроцент = Справка.Процент(Клиент);',                // 7
  '\tИначе',                                               // 8
  '\t\tПроцент = 0;',                                      // 9
  '\tКонецЕсли;',                                          // 10
  '\tРезультат = Сумма * Процент / 100;',                  // 11
  '\tВозврат Результат;',                                  // 12
  'КонецФункции',                                          // 13
  '',                                                      // 14
  'Процедура Проверить(Количество) Экспорт',               // 15
  '\tЕсли Количество <= 0 Тогда',                          // 16
  '\t\tВызватьИсключение "Количество должно быть больше нуля";', // 17
  '\tКонецЕсли;',                                          // 18
  '\tСообщить("Принято: " + Количество);',                 // 19
  'КонецПроцедуры',                                        // 20
  '',                                                      // 21
  'Функция Разбор(Текст) Экспорт',                         // 22
  '\tВозврат Число(Текст) * 2;',                           // 23
  'КонецФункции',                                          // 24
  '',                                                      // 25
  'Функция ПоЗаказу(Суммы, Заказ) Экспорт',                // 26
  '\tВозврат Суммы[Заказ];',                               // 27
  'КонецФункции',                                          // 28
  '',                                                      // 29
  'Функция Итог(Таблица) Экспорт',                         // 30
  '\tИтог = 0;',                                           // 31
  '\tДля Каждого Строка Из Таблица Цикл',                  // 32
  '\t\tИтог = Итог + Строка.Сумма;',                        // 33
  '\tКонецЦикла;',                                         // 34
  '\tВозврат Итог + Таблица.Количество();',                // 35
  'КонецФункции'].join('\n');                              // 36
const REL = 'CommonModules/Расчёт/Ext/Module.bsl';
const FILES = {
  'Configuration.xml': '<Configuration><ChildObjects><CommonModule>Расчёт</CommonModule><CommonModule>Справка</CommonModule></ChildObjects></Configuration>',
  'CommonModules/Расчёт.xml': '<MetaDataObject><CommonModule><Properties><Name>Расчёт</Name><Server>true</Server></Properties></CommonModule></MetaDataObject>',
  [REL]: MODULE,
};
const source = () => ({ extensions: [], read: (owner, rel) => (owner ? null : FILES[rel] ?? null), commonModules: () => ['Расчёт', 'Справка'] });
const runCode = (code, job) => runMethod(new ConfigIndex({ ...source(), read: (owner, rel) => (owner ? null : rel === REL ? code : FILES[rel] ?? null) }), { rel: REL, ...job });
const run = (job) => runMethod(new ConfigIndex(source()), { rel: REL, ...job });

test('a function with its arguments: the value, by name or by a line inside it', () => {
  const r = run({ method: 'Сумма', args: { А: 2, б: 3 } });
  assert.deepEqual([r.status, r.kind, r.target, r.value.kind, r.value.display], ['done', 'function', 'result', 'num', '5']);
  assert.deepEqual(r.questions, []);
  assert.equal(run({ line: 2, args: { А: 'а', Б: 'б' } }).value.text, 'аб');
});

test('Соответствие and ТаблицаЗначений arguments: references as keys, rows by columns', () => {
  const sums = { $qfcTyped: 'map', value: [['Документ.ЗаказКлиента.З1', 100], { key: 'Документ.ЗаказКлиента.З2', value: 50 }] };
  const hit = run({ method: 'ПоЗаказу', args: { Суммы: sums, Заказ: 'Документ.ЗаказКлиента.З2' } });
  assert.deepEqual([hit.status, hit.value.display], ['done', '50']);
  const miss = run({ method: 'ПоЗаказу', args: { Суммы: sums, Заказ: 'Документ.ЗаказКлиента.З3' } });
  assert.deepEqual([miss.status, miss.value.kind], ['done', 'undef']);
  const table = { $qfcTyped: 'table', rows: [{ Сумма: 10 }, { Сумма: 5 }] };
  const total = run({ method: 'Итог', args: { Таблица: table } });
  assert.deepEqual([total.status, total.value.display], ['done', '17']);
});

test('a call the analysis does not follow is a question; its answer decides the value', () => {
  const asked = run({ method: 'Скидка', args: { Сумма: 1000, Клиент: 'Справочник.Клиенты.Иванов' } });
  assert.equal(asked.status, 'needs-answers');
  const q = asked.questions.find((x) => x.kind === 'condition');
  assert.equal(q.question, 'Справка.Постоянный(Клиент)');
  assert.equal(q.answer_in, 'mocks.conditions');
  const regular = run({ method: 'Скидка', args: { Сумма: 1000, Клиент: 'Справочник.Клиенты.Иванов' }, mocks: { conditions: { [q.question]: false } } });
  assert.deepEqual([regular.status, regular.value.display], ['done', '0']);
  const half = run({ method: 'Скидка', args: { Сумма: 1000, Клиент: 'Справочник.Клиенты.Иванов' },
    mocks: { conditions: { [q.question]: true }, values: { 'Справка.Процент(Клиент)': 5 } } });
  assert.deepEqual([half.status, half.value.display, half.engine], ['done', '50', 'interpreter']);
  assert.deepEqual(half.answered, ['Справка.Постоянный(Клиент)']);
});

test('a variable at a line, not the result', () => {
  const r = run({ method: 'Скидка', line: 11, variable: 'Процент', args: { Сумма: 1, Клиент: null }, mocks: { conditions: { 'Справка.Постоянный(Клиент)': false } } });
  assert.deepEqual([r.target, r.variable, r.value.display], ['variable', 'Процент', '0']);
  assert.throws(() => run({ method: 'Скидка', variable: 'Процент' }), /укажите line/);
});

test('an exception the code raises, a message it shows, an error of the platform', () => {
  const raised = run({ method: 'Проверить', args: { Количество: 0 } });
  assert.equal(raised.status, 'raised');
  assert.match(raised.error, /Количество должно быть больше нуля/);
  const ok = run({ method: 'Проверить', args: { Количество: 3 } });
  assert.equal(ok.status, 'done');
  assert.deepEqual(ok.effects.map((e) => [e.kind, e.text]), [['message', 'Принято: 3']]);
  const bad = run({ method: 'Разбор', args: { Текст: 'абв' } });
  assert.ok(bad.errors.some((e) => e.line === 23 && /Число/.test(e.message)), JSON.stringify(bad));
  assert.equal(run({ method: 'Разбор', args: { Текст: '21' } }).value.display, '42');
});

test('a branch that decides only an effect is asked too', () => {
  const files = { ...FILES, [REL]: 'Функция Ф(К) Экспорт\n\tЕсли Справка.Флаг(К) Тогда\n\t\tСообщить("да");\n\tКонецЕсли;\n\tВозврат К;\nКонецФункции' };
  const src = { ...source(), read: (owner, rel) => (owner ? null : files[rel] ?? null) };
  const asked = runMethod(new ConfigIndex(src), { rel: REL, method: 'Ф', args: { К: 1 } });
  assert.deepEqual([asked.status, asked.value.display, asked.questions.map((q) => q.question)], ['needs-answers', '1', ['Справка.Флаг(К)']]);
  assert.equal(asked.effects[0].conditional, true);
  const yes = runMethod(new ConfigIndex(src), { rel: REL, method: 'Ф', args: { К: 1 }, mocks: { conditions: { 'Справка.Флаг(К)': true } } });
  assert.deepEqual([yes.status, yes.effects.map((e) => [e.text, e.conditional])], ['done', [['да', false]]]);
  const no = runMethod(new ConfigIndex(src), { rel: REL, method: 'Ф', args: { К: 1 }, mocks: { conditions: { 'Справка.Флаг(К)': false } } });
  assert.deepEqual([no.status, no.effects], ['done', []]);
});

test('wrong names are refused with what there is', () => {
  assert.throws(() => run({ method: 'Нет' }), /не найден.*Сумма, Скидка/);
  assert.throws(() => run({ method: 'Сумма', args: { В: 1 } }), /нет параметра «В».*А, Б/);
  assert.throws(() => run({ method: 'Сумма', line: 7 }), /в методе Скидка/);
  assert.throws(() => run({}), /Укажите method/);
});

test('code of no export: a fragment run in its procedure', () => {
  const fragment = wrapFragment('Функция Квадрат(Х)\n\tВозврат Х * Х;\nКонецФункции');
  const loose = mountLoose({ extensions: [], read: () => null, commonModules: () => [] });
  const src = Object.assign(Object.create(loose), { read: (o, r) => (r === LOOSE_REL ? fragment.text : loose.read(o, r)) });
  const r = runMethod(new ConfigIndex(src), { rel: LOOSE_REL, args: { Х: 7 } });
  assert.deepEqual([r.method, r.status, r.value.display], ['Квадрат', 'done', '49']);
  // Statements alone: their procedure, lines of the caller's text.
  const statements = wrapFragment('Х = 2 * 3;\nСообщить("Х=" + Х);\nВызватьИсключение "стоп";');
  const src2 = Object.assign(Object.create(loose), { read: (o, rr) => (rr === LOOSE_REL ? statements.text : loose.read(o, rr)) });
  const s = runMethod(new ConfigIndex(src2), { rel: LOOSE_REL, shift: statements.shift, line: 2, variable: 'Х' });
  assert.deepEqual([s.line, s.at, s.value.display], [null, 2, '6']);
  const whole = runMethod(new ConfigIndex(src2), { rel: LOOSE_REL, shift: statements.shift });
  assert.equal(whole.status, 'raised');
  assert.deepEqual(whole.effects.map((e) => [e.text, e.at.replace(/^.*:/, '')]), [['Х=6', '2']]);
});

test('expect: the verdict on the type, the value, the exception and the actions', () => {
  const sum = run({ method: 'Сумма', args: { А: 2, Б: 3 }, expect: { kind: 'Число', value: 5, errors: false } });
  assert.deepEqual(sum.check, { passed: true, failures: [] });
  const text = run({ method: 'Сумма', args: { А: '2', Б: 3 }, expect: { kind: 'Число' } });
  assert.equal(text.check.passed, false);
  assert.match(text.check.failures[0], /тип str, ожидался num/);
  assert.equal(run({ method: 'Проверить', args: { Количество: 0 }, expect: { error: 'больше нуля' } }).check.passed, true);
  assert.match(run({ method: 'Проверить', args: { Количество: 3 }, expect: { error: 'больше нуля' } }).check.failures[0], /статус done, ожидался raised/);
  assert.equal(run({ method: 'Проверить', args: { Количество: 3 }, expect: { effects: ['Принято: 3'] } }).check.passed, true);
  assert.match(run({ method: 'Проверить', args: { Количество: 3 }, expect: { effects: [] } }).check.failures[0], /не ожидались/);
  assert.match(run({ method: 'Разбор', args: { Текст: 'абв' }, expect: { errors: false } }).check.failures[0], /строка 23/);
  // An unanswered question: no pass.
  assert.match(run({ method: 'Скидка', args: { Сумма: 1, Клиент: null }, expect: { kind: 'Число' } }).check.failures[0], /нужны ответы/);
  assert.throws(() => run({ method: 'Сумма', args: { А: 1, Б: 1 }, expect: { тип: 'Число' } }), /нет ключа «тип»/);
});

test('cases: one call, shared and own values, a verdict each, branches covered', () => {
  const r = run({ method: 'Скидка', args: { Сумма: 1000, Клиент: 'Справочник.Клиенты.Иванов' }, expect: { kind: 'Число' },
    mocks: { values: { 'Справка.Процент(Клиент)': 5 } },
    cases: [
      { name: 'постоянный', mocks: { conditions: { 'Справка.Постоянный(Клиент)': true } }, expect: { value: 50 } },
      { name: 'разовый', mocks: { conditions: { 'Справка.Постоянный(Клиент)': false } }, expect: { value: 1 } },
    ] });
  assert.equal(r.status, 'cases');
  assert.deepEqual(r.cases.map((c) => [c.name, c.value.display, c.check.passed]), [['постоянный', '50', true], ['разовый', '0', false]]);
  assert.deepEqual([r.passed, r.failed], [1, 1]);
  assert.deepEqual(r.coverage.branches.map((b) => [b.line, b.text, b.ways.sort(), b.missing]), [[6, 'Справка.Постоянный(Клиент)', ['false', 'true'], undefined]]);
  assert.deepEqual([r.coverage.covered, r.coverage.ways], [2, 2]);
  // One case: what is left unproven.
  const one = run({ method: 'Проверить', args: { Количество: 3 }, coverage: true });
  assert.deepEqual(one.coverage.branches.map((b) => [b.line, b.missing]), [[16, ['true']]]);
  assert.throws(() => run({ method: 'Сумма', cases: [] }), /непустой массив/);
});

test('a call under a condition not known is cut by its own limit, the run goes on', () => {
  const code = [
    'Процедура Разобрать(Строки, Уровень)',
    '\tДля Каждого Строка Из Строки Цикл',
    ...Array.from({ length: 14 }, (_, i) => '\t\tЕсли Справка.Вид' + i + '(Строка) Тогда Разобрать(Строка.Строки, Уровень + 1); КонецЕсли;'),
    '\tКонецЦикла;',
    '\tПараметрыСеанса.Разбор = Новый Структура("Итог", 1);',
    'КонецПроцедуры',
    'Функция Главная() Экспорт',
    '\tПараметрыСеанса.Разбор = Неопределено;',
    '\tПараметрыСеанса.Другой = 7;',
    '\tЕсли Справка.Нужен() Тогда Разобрать(Справка.Строки(), 0); КонецЕсли;',
    '\tИтог = ПараметрыСеанса.Разбор.Итог;',   // no false «не является значением объектного типа»
    '\tВозврат ПараметрыСеанса.Другой;',
    'КонецФункции',
  ].join('\n');
  const from = Date.now();
  const r = runCode(code, { method: 'Главная', limits: { steps: 100_000_000, depth: 5000, seconds: 25 } });
  assert.equal(r.error, undefined);
  assert.equal(r.value && r.value.display, '7');
  assert.ok(r.questions.some((q) => JSON.stringify(q).includes('Справка.Нужен()')));
  assert.ok(Date.now() - from < 30000);
});

test('«Пока Истина» left by a condition assumed on the path does not run without an end', () => {
  const code = [
    'Функция Главная() Экспорт',
    '\tЕсли Справка.Дальше() Тогда',
    '\t\tПока Истина Цикл',
    '\t\t\tЕсли Не Справка.Дальше() Тогда Прервать; КонецЕсли;',
    '\t\t\tДля Сч = 1 По 300 Цикл Сумма = Сч * 2 + 1; КонецЦикла;',
    '\t\tКонецЦикла;',
    '\tКонецЕсли;',
    '\tВозврат 1;',
    'КонецФункции',
  ].join('\n');
  const from = Date.now();
  const r = runCode(code, { method: 'Главная', limits: { steps: 100_000_000, depth: 5000, seconds: 25 } });
  assert.equal(r.value && r.value.display, '1');
  assert.ok(Date.now() - from < 10000);
});
