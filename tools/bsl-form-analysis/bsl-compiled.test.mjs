import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { ConfigIndex, MergedModule } from './config-index.mjs';
import { evaluateAt } from './query-from-code.mjs';
import { evaluateCompiled } from './bsl-compiled.mjs';
import { TableRow } from './bsl-builtins.mjs';
import { bundle } from './build-browser.mjs';

const REL = 'CommonModules/Тест/Ext/Module.bsl';
function fixture(code, extensions = []) {
  const files = { 'Configuration.xml': '<Configuration><ChildObjects><CommonModule>Тест</CommonModule></ChildObjects></Configuration>', [REL]: code };
  const source = { extensions, read: (owner, rel) => owner ? null : files[rel] ?? null, commonModules: () => ['Тест'] };
  return { files, source, index: new ConfigIndex(source) };
}
const fn = (body, extra = '') => `Функция Тест() Экспорт\n${body}\nКонецФункции\n${extra}`;
function parity(code, extraJob = {}, expectedEngine = 'compiled') {
  const { index } = fixture(code);
  const job = { rel: REL, line: 1, ...extraJob };
  const fast = evaluateAt(index, { ...job, executionInfo: true });
  const slow = evaluateAt(index, { ...job, engine: 'interpreter' });
  const { execution, ...answer } = fast;
  assert.deepEqual(answer, slow);
  assert.equal(execution.engine, expectedEngine, execution.reason);
  return fast;
}

test('compiled: numeric loops, changed loop variable, continue, break and short circuit', () => {
  parity(fn(`Сумма = 0;
Для Счет = 1 По 100 Цикл
 Если Счет = 2 Тогда Продолжить; КонецЕсли;
 Если Счет = 20 Тогда Прервать; КонецЕсли;
 Сумма = Сумма + Счет * 3;
КонецЦикла;
Пока Сумма < 1000 Цикл Сумма = Сумма + 1; КонецЦикла;
Если Ложь И 1 / 0 = 3 Или Истина Тогда Возврат Сумма; КонецЕсли;
Возврат 0;`));
  parity(fn('Сумма = 0; Для Счет = 1 По 10 Цикл Сумма = Сумма + Счет; Счет = Счет + 1; КонецЦикла; Возврат Сумма;'));
  parity(fn('Для Счет = 3 По 2 Цикл Возврат 99; КонецЦикла; Возврат Счет;'));
  parity(fn('Счет = 10; Сумма = 0; Для Счет = 1 По Счет Цикл Сумма = Сумма + Счет; КонецЦикла; Возврат Сумма;'));
});

test('compiled: exact decimals, large integers and overflow use the shared numeric runtime', () => {
  for (const expr of ['0.1 + 0.2', '(1 / 3) * (1 / 3)', '9007199254740991 + 1', '9007199254740991 * 3',
    '-0.000000000000000000000001 + 0.000000000000000000000002', 'Окр(1 / 3, 25)',
    '0.100000000000000000000001 > 0.1', '9007199254740991 + 1 = 9007199254740991 + 2']) parity(fn('Возврат ' + expr + ';'));
});

test('compiled: pure strings reuse 1C builtins, array reads and escaped constants', () => {
  for (const expr of ['ВРег("ßıİабв")', 'НРег("İАБВ")', 'СтрДлина(Неопределено)',
    'СтрЗаменить("А-Б", "-", Неопределено)', 'Сред("123456", 2, 3)',
    'СтрСоединить(СтрРазделить("a;;b;", ";", Ложь), "/")']) parity(fn('Возврат ' + expr + ';'));
  parity(fn('Части = СтрРазделить("alpha,beta,gamma", ","); Возврат Части[0] + Части[2];'));
  // These characters remain data in the constant pool, never generated JS.
  const r = parity(fn('Возврат "\"\"; globalThis.compiledInjection = 1; //";'));
  assert.match(r.text, /globalThis/);
  assert.equal(globalThis.compiledInjection, undefined);
});

test('compiled: string fast path executes without the interpreter bridge', () => {
  const cases = [
    ['ВРег("ßﬃıİа😀")', { k:'str', v:'ßﬃIİА😀' }],
    ['НРег("İАẞ😀")', { k:'str', v:'İаß😀' }],
    ['СтрДлина("😀а")', { k:'num', v:3 }],
    ['СокрЛП("  а  ")', { k:'str', v:'а' }],
    ['СокрЛ("  а  ")', { k:'str', v:'а  ' }],
    ['СокрП("  а  ")', { k:'str', v:'  а' }],
    ['ПустаяСтрока("   ")', { k:'bool', v:true }],
    ['СтрЗаменить("а-а", "а", "$&")', { k:'str', v:'$&-$&' }],
    ['СтрЗаменить("аб", "", "-")', { k:'str', v:'а-б' }],
    ['Лев("абв", -1)', { k:'str', v:'' }],
    ['Прав("абв", 2)', { k:'str', v:'бв' }],
    ['Сред("абв", 0)', { k:'str', v:'абв' }],
    ['Сред("абв", 2, -1)', { k:'str', v:'бв' }],
    ['СтрНачинаетсяС("абв", "а")', { k:'bool', v:true }],
    ['СтрЗаканчиваетсяНа("абв", "в")', { k:'bool', v:true }],
    ['СтрСоединить(СтрРазделить("а;;б;", ";"), "/")', { k:'str', v:'а//б/' }],
    ['StrConcat(StrSplit("а;;б;", ";", False), "/")', { k:'str', v:'а/б' }],
  ];
  for (const [expr, want] of cases) {
    const { index } = fixture(fn('Возврат '+expr+';')), mod=index.commonModule('Тест');
    const got=evaluateCompiled(mod,mod.base.methods.get('тест'),[],{},()=>assert.fail('string call crossed the interpreter bridge: '+expr));
    assert.equal(got.used,true,expr+': '+got.reason);assert.deepEqual(got.value,want,expr);
    parity(fn('Возврат '+expr+';'));
  }
});

test('compiled: string coercion, omitted/invalid arguments and mutable split arrays preserve analysis', () => {
  for (const expr of [
    'ВРег(Истина)', 'СтрДлина(123.45)', 'СокрЛП(Неопределено)', 'Лев(123, 2)', 'Прав("абв", 1.5)',
    'Сред("абв", 2)', 'Сред("абв", 2, Истина)', 'Сред("абв", 2.5, 1.5)',
    'СтрЗаменить("а-а", "-", Неопределено)', 'СтрЗаменить("аб", "а", 12)',
    'СтрРазделить("а;;б;", ";", Неопределено)', 'СтрРазделить("а;;б;", ";",)',
    'СтрСоединить(СтрРазделить("а;б", ";"),)',
    'СтрНайти("абаба", "ба", НаправлениеПоиска.СКонца)',
  ]) parity(fn('Возврат '+expr+';'));
  parity(fn('А=СтрРазделить("а;б", ";"); Б=А; Б[0]="в"; А.Добавить("г"); Возврат СтрСоединить(Б, "/");'));
  parity(fn('А=Новый Массив; А.Добавить(12); А.Добавить(Неопределено); А.Добавить(Истина); Возврат СтрСоединить(А,"/");'));
  // Неопределено for a number and an empty beginning are refused (1C 8.3.27): the interpreter answers.
  parity(fn('Возврат Сред("абв", 2, Неопределено);'), {}, 'interpreter');
  parity(fn('Возврат СтрНачинаетсяС("абв", "");'), {}, 'interpreter');
  for (const expr of ['Лев("абв", Истина)', 'СтрРазделить()', 'СтрДлина()', 'СтрСоединить(1)', 'СтрЗаменить("а", , "б")']) {
    const {index}=fixture(fn('Возврат '+expr+';'));
    const {execution,...got}=evaluateAt(index,{rel:REL,line:1,executionInfo:true});
    assert.deepEqual(got,evaluateAt(index,{rel:REL,line:1,engine:'interpreter'}),expr);
  }
});

test('compiled: delimiter characters, UTF16 and bounded regex-cache eviction', () => {
  const quote=s=>'"'+s.replace(/"/g,'""')+'"';
  for(const delimiter of [']','[','\\','^','-','.*+?(){}|','',',;','😀','\u0000']) {
    const text='а'+delimiter+'б'+delimiter;
    parity(fn('Возврат СтрСоединить(СтрРазделить('+quote(text)+','+quote(delimiter)+',Ложь),"/");'));
  }
  // Each delimiter is different: repeated evaluation must survive cache eviction.
  parity(fn('Для Счетчик=1 По 200 Цикл Д=Строка(Счетчик); Части=СтрРазделить("а"+Д+"б",Д); КонецЦикла; Возврат СтрСоединить(Части,"/");'));
  for(const expr of ['Лев("😀а",1)', 'Прав("а😀",1)', 'Сред("😀а",2,1)']) parity(fn('Возврат '+expr+';'));
  // Functions of one string called directly, items of two split arrays read in turn.
  parity(fn('А=СтрРазделить(ВРег(СокрЛП(" а,б ")),","); Б=СтрРазделить("в;г",";"); Возврат А[0]+Б[0]+А[1]+Б[1]+СтрДлина(А[1])+ПустаяСтрока(НРег(" "));'));
});

test('compiled: quotients summed with numbers of another scale keep their digits', () => {
  parity(fn('Сумма=0; Для Счетчик=1 По 50 Цикл Сумма=Сумма+Счетчик/7-Счетчик*0.1; КонецЦикла; Возврат Строка(Сумма)+"|"+Окр(Сумма,4);'));
  parity(fn('А=-1/3-0.25+1/8; Б=А*3+0.75; Возврат Строка(А)+"|"+Строка(Б)+"|"+(А<Б)+"|"+Строка(1/0.0000003);'));
});

test('compiled: local call graph, default/omitted arguments and changing primitive types', () => {
  parity(fn('Возврат Помощник(3) + Помощник(, 4);', 'Функция Помощник(Знач А = 2, Знач Б = 5)\nВозврат А * Б;\nКонецФункции'));
  parity(fn('А = 1; А = "текст"; Возврат А;'));
  parity(fn('Перем А; Если Ложь Тогда А = 1; КонецЕсли; Возврат А = Неопределено;'));
});

test('compiled: unsafe graph is declined before any execution; guards preserve original errors', () => {
  const unsafe = [
    fn('Объект = Новый Файл("example.txt"); Возврат Объект;'),
    fn('Сообщить("эффект"); Возврат 1;'),
    fn('Возврат Константы.Число.Получить();'),
    'Перем А;\n' + fn('А = 3; Возврат А;'),
    fn('Выполнить "А = 1;"; Возврат 1;'),
  ];
  for (const code of unsafe) parity(code, { line: code.startsWith('Перем') ? 2 : 1 }, 'interpreter');
  for (const expr of ['1 / 0', 'Число("плохо")', 'СтрРазделить("a,b", ",")[9]']) parity(fn('Возврат ' + expr + ';'), {}, 'interpreter');
  for (const expr of ['1 + "2"', '"текст" + 3', '0 = Ложь', '1 = Истина']) parity(fn('Возврат ' + expr + ';'));
});

test('compiled: call mocks, unknown input, extensions and cursor/debugger keep analysis', () => {
  parity(fn('Возврат Сумма(1);', 'Функция Сумма(Знач А)\nВозврат А + 1;\nКонецФункции'), { mocks: { calls: { 'Сумма(1)': 9 } } }, 'interpreter');
  parity('Функция Тест(Знач А) Экспорт\nВозврат А + 1;\nКонецФункции', {}, 'interpreter');
  const code = fn('А = 1;\nА = А + 1;\nВозврат А;');
  parity(code, { line: 2, variable: 'А' }, 'interpreter');
  parity(code, { range: [2, 3] }, 'interpreter');
  parity(code, { check: true }, 'interpreter');
  parity(code, { debugStop: { line: 3 } }, 'interpreter');
  const { index } = fixture(code);
  const m = index.commonModule('Тест');
  const changed = new MergedModule(m.name, m.kind, m.base, [m.base]);
  const r = evaluateCompiled(changed, m.base.methods.get('тест'), [], {}, () => assert.fail('must not call builtin'));
  assert.equal(r.used, false); assert.match(r.reason, /extensions/);
});

test('compiled: caches code across wrappers, never results, invalidates on a new parsed source', () => {
  const { index } = fixture('Функция Тест(Знач А) Экспорт\nВозврат А + 1;\nКонецФункции');
  const m = index.commonModule('Тест'), method = m.base.methods.get('тест');
  const run = (module, n) => evaluateCompiled(module, method, [{ value: { k: 'num', v: n } }], {}, () => assert.fail());
  assert.equal(run(m, 1).value.v, 2);
  const next = run(new MergedModule(m.name, m.kind, m.base, []), 5);
  assert.equal(next.reused, true); assert.equal(next.value.v, 6);
  const other = fixture(fn('Возврат 99;')).index;
  assert.equal(evaluateAt(other, { rel: REL, line: 1, executionInfo: true }).display, '99');
});

test('compiled: zero step budget and bounded loops/depth decline rather than return partial success', () => {
  for (const body of ['Возврат 1;', 'Пока Истина Цикл КонецЦикла;']) {
    const { index } = fixture(fn(body)), m = index.commonModule('Тест');
    const r = evaluateCompiled(m, m.base.methods.get('тест'), [], { maxSteps: 0 }, () => assert.fail());
    assert.equal(r.used, false); assert.match(r.reason, /budget/);
  }
  const { index } = fixture(fn('Возврат Тест();')), m = index.commonModule('Тест');
  const r = evaluateCompiled(m, m.base.methods.get('тест'), [], { maxDepth: 3 }, () => assert.fail());
  assert.equal(r.used, false); assert.match(r.reason, /depth/);
});

test('compiled: browser bundle uses backend in Worker requests and falls back when code generation is denied', () => {
  const text = bundle();
  const code = fn('Сумма = 0; Для Счет = 1 По 100 Цикл Сумма = Сумма + Счет; КонецЦикла; Возврат Сумма;');
  for (const strings of [true, false]) {
    const { files } = fixture(code);
    let answer;
    const scope = { postMessage: msg => { answer = msg; } };
    const context = vm.createContext({ console, XMLHttpRequest: class {
      open(method, url) { this.method = method; this.url = url; }
      overrideMimeType() {} setRequestHeader() {}
      send() { const q = new URL(this.url, 'https://test').searchParams; const p = q.get('p')?.replace(/^R\//, ''); this.status = files[p] == null ? 404 : 200; this.responseText = q.has('exists') ? (files[p] == null ? '0' : '1') : files[p] ?? ''; }
    } }, { codeGeneration: { strings, wasm: false } });
    vm.runInContext(text, context);
    context.BslFormAnalysis.workerMain(scope);
    scope.onmessage({ data: { type: 'evaluate', id: 1, fileUrl: 'https://test/file', job: {
      roots: { '': 'R' }, extensions: [], commonModules: ['Тест'], sep: '/', rel: REL, line: 1, executionInfo: true,
    } } });
    assert.equal(answer.type, 'result', answer.message);
    assert.equal(answer.result.display.replace(/\s/g, ''), '5050');
    assert.equal(answer.result.execution.engine, strings ? 'compiled' : 'interpreter');
  }
});

test('compiled: eligible stored 1C programs have exactly the interpreted answer', t => {
  const programs = JSON.parse(fs.readFileSync(new URL('./bsl-programs.1c.json', import.meta.url), 'utf8'));
  let compiled = 0;
  for (const { code } of Object.values(programs)) {
    const { index } = fixture(fn(code + '\nВозврат Результат;'));
    const job = { rel: REL, line: 1 };
    const r = evaluateAt(index, { ...job, executionInfo: true });
    const { execution, ...answer } = r;
    if (execution.engine !== 'compiled') continue;
    compiled++;
    assert.deepEqual(answer, evaluateAt(index, { ...job, engine: 'interpreter' }));
  }
  assert.ok(compiled >= 210, 'stored corpus must exercise compilation, not just fallback: ' + compiled);
  t.diagnostic(`compiled ${compiled}/${Object.keys(programs).length} stored programs`);
});

test('compiled: local mutable arrays, structures/maps, aliases and live foreach', () => {
  parity(fn(`М=Новый Массив; М.Добавить(1); М.Добавить(2); Другой=М;
Сумма=0; Для Каждого Значение Из М Цикл
 Сумма=Сумма+Значение; Если Значение=2 Тогда Другой.Добавить(3); КонецЕсли;
КонецЦикла; М[1.9]=7; Возврат Сумма+Другой[1]+М.Количество();`));
  parity(fn(`С=Новый Структура("А,Б",1,2); С.Вставить("В",3); Сумма=0;
Для Каждого Пара Из С Цикл Сумма=Сумма+Пара.Значение; С[Пара.Ключ]=Пара.Значение*10; КонецЦикла;
М=Новый Соответствие; М[С]=9; Возврат Сумма+С.А+С.Б+М[С];`));
  parity(fn('К=99; М=Новый Массив; Для Каждого К Из М Цикл КонецЦикла; Возврат К;'));
  parity(fn('М=Новый Массив; М.Добавить(1); М.Добавить(2); С=0; Для Каждого Х Из М Цикл С=С+Х; М.Очистить(); КонецЦикла; Возврат С;'));
});

test('compiled: value tables, typed columns, grouped totals and a value tree share runtime semantics', () => {
  parity(fn(`Т=Новый ТаблицаЗначений; Т.Колонки.Добавить("Код"); Т.Колонки.Добавить("Сумма",Новый ОписаниеТипов("Число"));
Для Счет=1 По 20 Цикл Р=Т.Добавить(); Р.Код=Счет%3; Р.Сумма=Счет*0.1; КонецЦикла;
Т.Свернуть("Код","Сумма"); Т.Сортировать("Код Возр"); Названия="";
Для Каждого К Из Т.Колонки Цикл Названия=Названия+К.Имя; КонецЦикла;
Возврат Названия+"|"+Т.Количество()+"|"+Т.Итог("Сумма");`));
  // Rows of Добавить keep their table through a sort, a copy and a move (Индекс);
  // the sort compares integers, decimals and negative numbers.
  parity(fn(`Т=Новый ТаблицаЗначений; Т.Колонки.Добавить("Код"); Т.Колонки.Добавить("Имя");
Для Каждого Код Из СтрРазделить("3;-0.5;10;2.5;0;-3", ";") Цикл Р=Т.Добавить(); Р.Код=Число(Код); Р.Имя="и"+Код; КонецЦикла;
Т.Сортировать("Код Возр"); К=Т.Скопировать(); П=К[0]; Т.Сдвинуть(Т[5], -5); Порядок="";
Для Каждого С Из Т Цикл Порядок=Порядок+С.Имя+","; КонецЦикла;
Возврат Порядок+Т.Индекс(Т[2])+К.Индекс(П)+Т.Индекс(П)+Т.Итог("Код");`));
  parity(fn(`Д=Новый ДеревоЗначений; Д.Колонки.Добавить("Имя"); Р=Д.Строки.Добавить(); Р.Имя="Корень";
Под=Р.Строки.Добавить(); Под.Имя="Дочерняя"; Возврат Р.Имя+Под.Имя;`));
});

test('compiled: JSON writer/reader, fixed data and text/XML in memory', () => {
  parity(fn(`С=Новый Структура("Код,Имя",7,"Тест"); Запись=Новый ЗаписьJSON;
Запись.УстановитьСтроку(); ЗаписатьJSON(Запись,С); Текст=Запись.Закрыть();
Чтение=Новый ЧтениеJSON; Чтение.УстановитьСтроку(Текст); Данные=ПрочитатьJSON(Чтение); Чтение.Закрыть();
Ф=Новый ФиксированнаяСтруктура(Данные); Возврат Ф.Имя+Строка(Ф.Код);`));
  // The direct subsets (Новый, УстановитьСтроку, Закрыть, ЗаписатьJSON, ПрочитатьJSON)
  // and what they leave to the bridge: escapes, a format, a map, errors.
  parity(fn(`Д=Новый Структура("А, Б ,В",1,"к""в\\"+Символ(9)+Символ(10)+"ё"); Д.Вставить("Г",Новый Массив); Д.Г.Добавить(Истина); Д.Г.Добавить(Неопределено); Д.Г.Добавить(-2.5);
З=Новый ЗаписьJSON; З.УстановитьСтроку(); ЗаписатьJSON(З,Д); Т=З.Закрыть();
П=Новый ПараметрыЗаписиJSON(," "); З.УстановитьСтроку(П); ЗаписатьJSON(З,Д); Т2=З.Закрыть();
Ч=Новый ЧтениеJSON; Ч.УстановитьСтроку(Т); С=ПрочитатьJSON(Ч, Истина); Ч.Закрыть();
Ч.УстановитьСтроку(Т2); С2=ПрочитатьJSON(Ч); Ч.Закрыть();
Н=Новый Структура("А,Б",1); Возврат Т+"|"+Т2+"|"+С["Б"]+"|"+Строка(С["Г"][2])+"|"+С2.В+"|"+Н.Б+"|"+Новый Структура;`));
  for (const body of ['З=Новый ЗаписьJSON; З.УстановитьСтроку(); Т=Новый ТаблицаЗначений; ЗаписатьJSON(З,Т);',
    'Ч=Новый ЧтениеJSON; Ч.УстановитьСтроку("{""а"":"); ПрочитатьJSON(Ч);', 'Ч=Новый ЧтениеJSON; Ч.УстановитьСтроку(5);',
    'З=Новый ЗаписьJSON; З.УстановитьСтроку(5);', 'С=Новый Структура("1А");', 'Ч=Новый ЧтениеJSON; Ч.УстановитьСтроку("1"); Х=Ч.Закрыть();',
    'Ч=Новый ЧтениеJSON; Ч.УстановитьСтроку("[1]"); Х=ПрочитатьJSON(Ч,,,Истина);'])
    parity(fn(`Попытка ${body} Возврат "без ошибки"; Исключение Возврат ОписаниеОшибки(); КонецПопытки;`));
  // The text of a writer never set is unknown: the analyzer gives it.
  parity(fn('З=Новый ЗаписьJSON; Возврат З.Закрыть();'));
  parity(fn('Т=Новый ТекстовыйДокумент; Т.УстановитьТекст("строка"); Т.ДобавитьСтроку("другая"); Возврат Т.ПолучитьТекст();'));
  parity(fn('Т=Новый ЗаписьXML; Т.УстановитьСтроку(); Т.ЗаписатьНачалоЭлемента("root"); Т.ЗаписатьТекст("Тест"); Т.ЗаписатьКонецЭлемента(); Возврат Т.Закрыть();'));
});

test('compiled: reference parameters and procedure calls preserve aliasing and output slots', () => {
  parity(fn('А=1; Увеличить(А); Возврат А;', 'Процедура Увеличить(А)\nА=А+2;\nКонецПроцедуры'));
  parity(fn('С=Новый Структура("А",1); М=Новый Массив; М.Добавить(2); Увеличить(С.А); Увеличить(М[0]); Возврат С.А+М[0];', 'Процедура Увеличить(А)\nА=А+2;\nКонецПроцедуры'));
  parity(fn('С=Новый Структура("А",5); Б=0; Есть=С.Свойство("А",Б); Возврат Б+?(Есть,1,0);'));
  parity(fn('А=Новый Структура("Код",7);Б=Неопределено;КопироватьДанныеФормы(А,Б);Возврат Б.Код;'));
  parity(fn('А=2; С=Новый Структура("А",1); Прочитать(С.А, С); Возврат С.А;', 'Процедура Прочитать(А, Знач С)\nС.А=9;\nКонецПроцедуры'));
});

test('compiled: unused module variables are allowed, accessed state is not local, VAR resets a slot',()=>{
  parity('Перем Кеш;\n'+fn('Возврат 7;'),{line:2});
  parity('Перем Кеш;\n'+fn('Кеш=7;Возврат Кеш;'),{line:2},'interpreter');
  parity('Перем Кеш;\n'+fn('Возврат Кеш;'),{line:2},'interpreter');
  parity(fn('А=5;Перем А;Возврат А;'));
});

test('compiled: labels and jumps cross nested branches and loop control reaches the BSL loop', () => {
  parity(fn('А=0; ~Начало: А=А+1; Если А<5 Тогда Перейти ~Начало; КонецЕсли; Возврат А;'));
  parity(fn('С=0; Для Х=1 По 5 Цикл ~Метка: Если Х=2 Тогда Продолжить; КонецЕсли; С=С+Х; Если Х=4 Тогда Прервать; КонецЕсли; КонецЦикла; Возврат С;'));
});

test('compiled: exception regions preserve return/control flow, locals, references and source diagnostics',()=>{
  parity(fn('А=1;Попытка А=А+2;Х=1/0;Исключение А=А+3;КонецПопытки;Возврат А;'));
  parity(fn('Попытка Возврат 7;Исключение Возврат 8;КонецПопытки;'));
  parity(fn('С=0;Для Х=0 По 3 Цикл Попытка Если Х=2 Тогда Продолжить;КонецЕсли;С=С+10/Х;Исключение С=С+1;КонецПопытки;КонецЦикла;Возврат С;'));
  parity(fn('Попытка ВызватьИсключение "тест";Исключение Возврат КраткоеПредставлениеОшибки(ИнформацияОбОшибке());КонецПопытки;'));
  parity(fn('Возврат Помощник();','Функция Помощник()\nПопытка Х=1/0;Исключение Возврат КраткоеПредставлениеОшибки(ИнформацияОбОшибке());КонецПопытки;\nКонецФункции'));
  // By reference: the method's own ВызватьИсключение writes the parameter back, a platform error or a callee's exception does not.
  parity(fn('А=1;Попытка Изменить(А);Исключение КонецПопытки;Возврат А;','Процедура Изменить(Х)\nХ=5;\nВызватьИсключение "стоп";\nКонецПроцедуры'));
  parity(fn('А=1;Попытка Изменить(А);Исключение КонецПопытки;Возврат А;','Процедура Изменить(Х)\nХ=5;\nХ=Х/0;\nКонецПроцедуры'));
  parity(fn('А=1;Попытка Изменить(А);Исключение КонецПопытки;Возврат А;','Процедура Изменить(Х)\nХ=5;\nГлубже();\nКонецПроцедуры\nПроцедура Глубже()\nВызватьИсключение "глубже";\nКонецПроцедуры'));
  parity(fn('А=1;Попытка Изменить(А);Исключение КонецПопытки;Возврат А;','Процедура Изменить(Х)\nХ=5;\nПопытка ВызватьИсключение "внутри";Исключение Х=7;ВызватьИсключение;КонецПопытки;\nКонецПроцедуры'));
  parity(fn('М=Новый Массив;Попытка Заполнить(М);Исключение КонецПопытки;Возврат М.Количество();','Процедура Заполнить(М)\nМ.Добавить(1);\nПопытка ВызватьИсключение "а";Исключение М.Добавить(2);ВызватьИсключение;КонецПопытки;\nКонецПроцедуры'));
  parity(fn('С=Новый Структура("Поле",1);Попытка Изменить(С.Поле);Исключение КонецПопытки;Возврат С.Поле;','Процедура Изменить(Х)\nХ=9;\nВызватьИсключение "стоп";\nКонецПроцедуры'));
  parity(fn('Х=0;Попытка Х=Посчитать();Исключение Х=-1;КонецПопытки;Возврат Х;','Функция Посчитать()\nВызватьИсключение "в выражении";\nКонецФункции'));
  // Errors of builtins and of methods the analyzer raises are caught as well.
  parity(fn('Попытка Х=Число("абв");Исключение Возврат ИнформацияОбОшибке().Описание;КонецПопытки;'));
  parity(fn('С=Новый Структура("А",1);Попытка Х=С.Получить("А");Исключение Возврат ОписаниеОшибки();КонецПопытки;'));
  // A missing field raises inside Попытка; the description is restored after it; a re-raise reaches the outer one.
  parity(fn('С=Новый Структура("А",1);Попытка Х=С.Нет;Исключение Возврат ОписаниеОшибки();КонецПопытки;'));
  parity(fn('Попытка ВызватьИсключение "первая";Исключение КонецПопытки;Возврат "["+ОписаниеОшибки()+"]";'));
  parity(fn('Попытка Попытка ВызватьИсключение "внутренняя";Исключение ВызватьИсключение;КонецПопытки;Исключение Возврат ОписаниеОшибки();КонецПопытки;'));
  parity(fn('Попытка Попытка Х=1/0;Исключение Х=Неопределено+1;КонецПопытки;Исключение Возврат ОписаниеОшибки();КонецПопытки;'));
  parity(fn('А=0;~М: А=А+1;Попытка Если А<3 Тогда Перейти ~М;КонецЕсли;Исключение КонецПопытки;Возврат А;'));
  parity(fn('Для Х=1 По 5 Цикл Попытка Если Х=3 Тогда Прервать;КонецЕсли;Исключение КонецПопытки;КонецЦикла;Возврат Х;'));
  // Not caught: the analyzer reruns the method and reports the error.
  assert.equal(parity(fn('Х=1;Попытка Х=2;Исключение КонецПопытки;ВызватьИсключение "наружу";'),{},'interpreter').execution.reason,'uncaught exception');
  assert.equal(parity(fn('Возврат 1/0;'),{},'interpreter').execution.reason,'uncaught exception');
});

test('compiled: cross-module functions/procedures, type propagation and dependency invalidation', () => {
  const {index,files,source}=fixture(fn('А=3; Помощник.Пополнить(А); Возврат Помощник.Текст(А);'));
  files['CommonModules/Помощник/Ext/Module.bsl']='Процедура Пополнить(А) Экспорт\nА=А+2;\nКонецПроцедуры\nФункция Текст(Знач А) Экспорт\nВозврат "Число:"+А;\nКонецФункции';
  source.commonModules=()=>['Тест','Помощник'];
  const firstIndex=new ConfigIndex(source),job={rel:REL,line:1,executionInfo:true};
  const first=evaluateAt(firstIndex,job);
  assert.equal(first.execution.engine,'compiled',first.execution.reason);assert.equal(first.text,'Число:5');
  assert.equal(first.execution.methods,3);
  const text=first.execution.ir.methods.find(m=>m.name.endsWith('.Текст'));
  assert.deepEqual(text.returns,['str']);assert.ok(text.parameters[0].types.includes('int'));
  const {execution,...answer}=first;assert.deepEqual(answer,evaluateAt(firstIndex,{rel:REL,line:1,engine:'interpreter'}));
  // Same root AST, a replaced dependency: the old compiled graph cannot survive.
  const root=firstIndex.commonModule('Тест').base;
  files['CommonModules/Помощник/Ext/Module.bsl']=files['CommonModules/Помощник/Ext/Module.bsl'].replace('А=А+2','А=А+7');
  const fresh=new ConfigIndex(source);
  fresh.cache.set('cm:тест',new MergedModule('Тест','common',root,[]));
  const changed=evaluateAt(fresh,job);assert.equal(changed.text,'Число:10');assert.equal(changed.execution.cached,false);
});

test('compiled: external calls preserve the existing BSP intrinsic dispatch',()=>{
  const {source,files}=fixture(fn('Возврат ОбщегоНазначения.ЗначениеСсылочногоТипа(5);'));
  source.commonModules=()=>['Тест','ОбщегоНазначения'];
  files['CommonModules/ОбщегоНазначения/Ext/Module.bsl']='Функция ЗначениеСсылочногоТипа(Знач А) Экспорт\nВозврат Истина;\nКонецФункции';
  const index=new ConfigIndex(source),job={rel:REL,line:1};
  const {execution,...fast}=evaluateAt(index,{...job,executionInfo:true});
  assert.equal(execution.engine,'compiled',execution.reason);
  assert.deepEqual(fast,evaluateAt(index,{...job,engine:'interpreter'}));assert.equal(fast.display,'Ложь');
});

test('compiled: private input clones preserve aliases/cycles and reject opaque resources/accessors', () => {
  const {index}=fixture('Функция Тест(Знач А, Знач Б) Экспорт\nВозврат А=Б;\nКонецФункции');
  const m=index.commonModule('Тест'), method=m.base.methods.get('тест');
  const input={k:'array',items:[],conds:[]};input.items.push(input);input.conds.push(null);
  const seen=[];
  const r=evaluateCompiled(m,method,[{value:input},{value:input}],{},()=>assert.fail(),(op,node,values)=>{
    if(op==='normalizeInput'){seen.push(values[0]);return values[0];}
    if(op==='binary')return {k:'bool',v:values[0]===values[1]};
    assert.fail(op);
  });
  assert.equal(r.used,true,r.reason);assert.equal(r.value.v,true);assert.notEqual(seen[0],input);assert.equal(seen[0].items[0],seen[0]);
  let accessed=false;const accessor={};Object.defineProperty(accessor,'k',{get(){accessed=true;return 'array';}});
  const refused=evaluateCompiled(m,method,[{value:accessor}],{},()=>assert.fail());assert.equal(refused.used,false);assert.equal(accessed,false);
});

test('compiled: a value table row input is cloned with its table and the place it was added', () => {
  const {index}=fixture('Функция Тест(Знач Р) Экспорт\nВозврат Р;\nКонецФункции');
  const m=index.commonModule('Тест'), method=m.base.methods.get('тест');
  const table={k:'array',items:[],conds:[],tabular:true,valueTable:true,columns:new Map([['код',null]])};
  const row=new TableRow(new Map([['код',{name:'Код',value:{k:'num',v:1}}]]),table.columns,{src:'Тест',line:3});
  row.owner=table;table.items.push(row);table.conds.push(null);
  const r=evaluateCompiled(m,method,[{value:row}],{},()=>assert.fail(),(op,node,values)=>{if(op==='normalizeInput')return values[0];assert.fail(op);});
  assert.equal(r.used,true,r.reason);
  assert.ok(r.value instanceof TableRow);assert.notEqual(r.value,row);assert.notEqual(r.value.owner,table);
  assert.equal(r.value.owner.items[0],r.value);assert.equal(r.value.columns,r.value.owner.columns);
  assert.deepEqual(r.value.srcEffect,{src:'Тест',line:3});assert.deepEqual(Object.keys(r.value),['k','map','columns']);
});

test('compiled: deterministic generated arithmetic/branch/loop combinations match the interpreter', () => {
  for (let n = 1; n <= 100; n++) {
    const bound = 1 + n % 17, start = n % 4, divisor = 1 + n % 5;
    const code = fn(`Счет = ${bound}; Сумма = ${n % 2 ? '0.1' : '0'};
Для Счет = ${start} По Счет Цикл
 Если Счет % ${divisor} = 0 Тогда Сумма = Сумма + Счет * ${n};
 ИначеЕсли Счет > 10 Тогда Сумма = Сумма - 0.01;
 Иначе Сумма = Сумма + Счет / ${divisor}; КонецЕсли;
КонецЦикла;
Возврат ?(Сумма > 0, Сумма, -Сумма);`);
    parity(code);
  }
});
