import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main } from './bslrun.mjs';
import { openCode, openModule, run, evaluate, checkRuntime, checkStatic, checkPaths } from './api.mjs';

const at = (rel) => fileURLToPath(new URL('./examples/' + rel, import.meta.url));
const MODULE = at('src/cf/CommonModules/Цены/Ext/Module.bsl');
async function cli(...argv) {
  const out = [], err = [];
  const code = await main(argv, (s) => out.push(s), (s) => err.push(s));
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('run: the value, the messages and the exit codes', async () => {
  const done = await cli('run', MODULE, 'ЦенаСоСкидкой', '--arg', 'Цена=200', '--arg', 'Процент=15');
  assert.deepEqual(done, { code: 0, out: 'Скидка: 15%\n= 170', err: '' });
  const raised = await cli('run', MODULE, 'ЦенаСоСкидкой', '--arg', 'Цена=200', '--arg', 'Процент=101');
  assert.equal(raised.code, 1);
  assert.match(raised.out, /Скидка больше цены/);
  const asked = await cli('run', MODULE, 'ЦенаСоСкидкой', '--arg', 'Цена=200');
  assert.equal(asked.code, 3);
  assert.match(asked.out, /Процент > 100 -> mocks\.conditions/);
  const wrong = await cli('run', MODULE, 'НетТакого');
  assert.equal(wrong.code, 2);
  assert.match(wrong.err, /не найден/);
  assert.equal((await cli('run', MODULE, '--нет')).code, 2);
});

test('run: cases, a query over the tables given, a file of statements', async () => {
  const cases = await cli('run', MODULE, 'ЦенаСоСкидкой', '--cases', at('cases.json'));
  assert.equal(cases.code, 0);
  assert.match(cases.out, /Пройдено 2, не пройдено 0, ветвей 2 из 2/);
  assert.equal((await cli('run', MODULE, 'СуммаЗаказов', '--arg', 'Клиент=Справочник.Клиенты.Иванов', '--mocks', at('orders.json'))).out, '= 350,5');
  assert.equal((await cli('run', at('hello.bsl'))).out, 'Привет 1\nПривет 2\nПривет 3');
});

test('eval and --json', async () => {
  assert.deepEqual(await cli('eval', '2 + 2 * 2'), { code: 0, out: '= 6', err: '' });
  assert.equal(JSON.parse((await cli('eval', 'ВРег("абв")', '--json')).out).value.text, 'АБВ');
});

test('api: open, run, evaluate, check', () => {
  assert.equal(run(openCode('Функция Два()\nВозврат 2;\nКонецФункции')).value.display, '2');
  assert.equal(evaluate('Лев("абв", 1)').value.text, 'а');
  const module = openModule(MODULE);
  assert.deepEqual(checkRuntime(module).errors.map((e) => [e.line, e.method]), [[20, 'СОшибкой']]);
  assert.deepEqual(checkStatic(module).errors, []);
});

test('check: errors fail the build, the baseline and --fail-on let it pass, reports are written', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-'));
  try {
    const file = (n) => path.join(dir, n);
    const src = at('src');
    const failed = await cli('check', src, ...['sarif', 'junit', 'gitlab', 'sonar', 'json'].flatMap((f) => ['--report', f + '=' + file(f)]));
    assert.equal(failed.code, 1, failed.err);
    assert.match(failed.out, /Module\.bsl:20: ошибка \[execution\] СОшибкой: Поле объекта не обнаружено \(Цена\)/);
    const read = (f) => JSON.parse(fs.readFileSync(file(f), 'utf8'));
    const [result] = read('sarif').runs[0].results;
    assert.deepEqual([result.ruleId, result.level, result.locations[0].physicalLocation.region.startLine], ['execution', 'error', 20]);
    assert.doesNotMatch(result.locations[0].physicalLocation.artifactLocation.uri, /[А-я\\]/);
    assert.match(fs.readFileSync(file('junit'), 'utf8'), /tests="2" failures="1" errors="0"[\s\S]*<failure message="20: Поле объекта/);
    assert.deepEqual(read('gitlab').map((e) => [e.severity, e.location.lines.begin]), [['major', 20]]);
    assert.deepEqual(read('sonar').issues.map((e) => [e.type, e.primaryLocation.textRange.startLine]), [['BUG', 20]]);
    assert.equal(read('json').modules, 2);
    assert.equal((await cli('check', src, '--write-baseline', file('base.json'))).code, 0);
    const known = await cli('check', src, '--baseline', file('base.json'));
    assert.deepEqual([known.code, /известных из базового списка 1/.test(known.out)], [0, true]);
    assert.equal((await cli('check', src, '--fail-on', 'never')).code, 0);
    assert.equal((await cli('check', src, '--static')).code, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('check: a wrong call is 2, never a pass', async () => {
  for (const argv of [[], ['нет-такого'], [at('src'), '--report', 'pdf=x'], [at('src'), '--fail-on', 'info'], [at('src'), '--static', '--run'], [at('src'), '--нет']])
    assert.equal((await cli('check', ...argv)).code, 2, argv.join(' '));
});

test('check: an extension over its configuration, the changed files only', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-')));
  try {
    fs.cpSync(at('src'), path.join(dir, 'src'), { recursive: true });
    const put = (rel, text) => { const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
    put('src/cfe/Доработки/Configuration.xml', '<MetaDataObject><Configuration><Properties><Name>Доработки</Name><ConfigurationExtensionPurpose>Customization</ConfigurationExtensionPurpose></Properties><ChildObjects><CommonModule>дор_Цены</CommonModule></ChildObjects></Configuration></MetaDataObject>');
    put('src/cfe/Доработки/CommonModules/дор_Цены.xml', '<MetaDataObject><CommonModule><Properties><Name>дор_Цены</Name><Server>true</Server></Properties></CommonModule></MetaDataObject>');
    const MODULE_EXT = 'src/cfe/Доработки/CommonModules/дор_Цены/Ext/Module.bsl';
    put(MODULE_EXT, 'Функция Цена() Экспорт\n\tВозврат Цены.ЦенаСоСкидкой(100, 10);\nКонецФункции');
    const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { stdio: 'pipe' });
    git('init', '-q'); git('add', '.'); git('commit', '-qm', '1');
    const options = { paths: ['src'], changed: 'HEAD' };
    assert.equal((await checkPaths(options, { cwd: dir })).modules, 0);
    put(MODULE_EXT, 'Функция Цена() Экспорт\n\tВозврат Цены.НетТакой(100, 10);\nКонецФункции');
    const r = await checkPaths(options, { cwd: dir });
    assert.deepEqual(r.failures, []);
    assert.equal(r.modules, 1);
    assert.deepEqual(r.issues.map((e) => [e.path, e.line, e.level]), [[MODULE_EXT, 2, 'error']], JSON.stringify(r.issues));
    // The base of the extension is not there: not checked, and said so.
    fs.rmSync(path.join(dir, 'src/cf'), { recursive: true });
    assert.equal((await checkPaths({ paths: ['src/cfe'] }, { cwd: dir })).failures.length, 1);
    await assert.rejects(checkPaths({ paths: ['src'], changed: 'нет-ветки' }, { cwd: dir }), /git merge-base/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the limits of a run: long loops and deep calls run, an endless one is named', () => {
  const code = (body) => openCode('Функция Р(Н)\nЕсли Н = 0 Тогда Возврат 0; КонецЕсли;\nВозврат 1 + Р(Н - 1);\nКонецФункции\nФункция Т() Экспорт\n' + body + '\nКонецФункции');
  assert.equal(run(code('С = 0; Для А = 1 По 300000 Цикл С = С + 1; КонецЦикла; Возврат С;'), { method: 'Т' }).value.display.replace(/\D/g, ''), '300000');
  assert.equal(run(code('Возврат Р(200);'), { method: 'Т' }).value.display, '200');
  const deep = run(code('Возврат Р(500);'), { method: 'Т' });
  assert.equal(deep.status, 'failed');
  assert.match(deep.error, /вложенность вызовов больше/);
  const long = run(code('Пока Истина Цикл С = 1; КонецЦикла;'), { method: 'Т', limits: { steps: 10000 } });
  assert.equal(long.status, 'failed');
  assert.match(long.error, /превышен предел шагов: 10\s000/);
});

test('background jobs: run at once, their state seen by what was waited for or found', () => {
  const text = [
    'Процедура Работа(М, Число_) Экспорт', 'М.Добавить(5);', 'Сообщить("Готово " + Число_ + " " + М.Количество());', 'КонецПроцедуры',
    'Процедура Упасть(А) Экспорт', 'ВызватьИсключение "Сломалось " + А;', 'КонецПроцедуры', 'Процедура Своя()', 'КонецПроцедуры',
    'Функция Т() Экспорт', 'Р = Новый Массив; М = Новый Массив; М.Добавить(1);',
    'П = Новый Массив; П.Добавить(М); П.Добавить(7);',
    'З = ФоновыеЗадания.Выполнить("Цены.Работа", П, "К1", "Имя1"); Р.Добавить("" + З.Состояние);',
    'Н = ФоновыеЗадания.НайтиПоУникальномуИдентификатору(З.УникальныйИдентификатор);',
    'Р.Добавить("" + Н.Состояние + "," + Н.Ключ + "," + Н.Наименование + "," + М.Количество());',
    'Для Каждого С Из Н.ПолучитьСообщенияПользователю(Истина) Цикл Р.Добавить(С.Текст); КонецЦикла;',
    'П = Новый Массив; П.Добавить("тут"); З = ФоновыеЗадания.Выполнить("Цены.Упасть", П); З = З.ОжидатьЗавершенияВыполнения(10);',
    'Р.Добавить("" + З.Состояние + "," + З.ИнформацияОбОшибке.Описание);',
    'Для Каждого Имя Из СтрРазделить("Цены.Нет,Цены.Своя", ",") Цикл Попытка ФоновыеЗадания.Выполнить(Имя); Исключение Р.Добавить(КраткоеПредставлениеОшибки(ИнформацияОбОшибке())); КонецПопытки; КонецЦикла;',
    'Возврат СтрСоединить(Р, "|");', 'КонецФункции'].join('\n');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-'));
  try {
    fs.cpSync(at('src'), path.join(dir, 'src'), { recursive: true });
    const module = path.join(dir, 'src/cf/CommonModules/Цены/Ext/Module.bsl');
    fs.writeFileSync(module, text);
    const r = run(openModule(module), { method: 'Т' });
    assert.equal(r.status, 'done', r.error || JSON.stringify(r.questions));
    assert.equal(r.value.text, 'Задание выполняется|Задание выполнено,К1,Имя1,1|Готово 7 2|Задание завершено с ошибками,Сломалось тут|Метод задания не найден:  Цены:Нет|Метод задания не найден:  Цены:Своя');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('html: tables, trees and nested values', () => {
  const page = (body, extra = {}) => run(openCode('Функция Т() Экспорт\n' + body + '\nКонецФункции'), { method: 'Т', html: true, ...extra }).html;
  const table = page('Т = Новый ТаблицаЗначений; Т.Колонки.Добавить("Имя"); Т.Колонки.Добавить("Сумма", , "Сумма, руб."); С = Т.Добавить(); С.Имя = "<b>&"; С.Сумма = 1.5; Сообщить("ок"); Возврат Т;');
  assert.match(table, /<h2>ТаблицаЗначений \(1\)<\/h2>/);
  assert.match(table, /<th scope="col">Имя<\/th><th scope="col" title="Сумма, руб.">Сумма<\/th>/);
  assert.match(table, /&lt;b&gt;&amp;<\/span><\/td><td><span class="num">1,5</);
  assert.ok(!table.includes('<b>&') && table.includes('<li>ок</li>'));
  const tree = page('Д = Новый ДеревоЗначений; Д.Колонки.Добавить("Имя"); С = Д.Строки.Добавить(); С.Имя = "верх"; В = С.Строки.Добавить(); В.Имя = "низ"; Возврат Д;');
  assert.match(tree, /<tr data-level="0">.*верх.*<tr data-level="1">.*низ/);
  assert.match(page('А = Новый Массив; А.Добавить(А); Возврат А;'), /Тот же объект/);
  assert.match(page('Возврат Новый Структура("А, Б", 1, СтрРазделить("х,у", ","));'), /<th scope="row">А<\/th>.*<summary>Массив \(2\)<\/summary>/);
  assert.match(page('ВызватьИсключение "нет <данных>";'), /class="bad">Исключение: .*нет &lt;данных&gt;/);
  assert.match(page('Возврат Новый Структура("К", Справочники.Х.НайтиПоКоду("1").Цена);'), /class="unknown"/);
});

test('html: a spreadsheet document with its look', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-html-'));
  try {
    const templates = path.join(dir, 'src/cf/CommonTemplates/Лист/Ext');
    fs.mkdirSync(templates, { recursive: true });
    fs.writeFileSync(path.join(dir, 'src/cf/Configuration.xml'), '<MetaDataObject><Configuration><Properties><Name>Т</Name></Properties></Configuration></MetaDataObject>');
    fs.writeFileSync(path.join(templates, 'Template.xml'), `<document xmlns="http://v8.1c.ru/8.2/data/spreadsheet" xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:v8ui="http://v8.1c.ru/8.1/data/ui"><columns><size>3</size><columnsItem><index>0</index><column><formatIndex>1</formatIndex></column></columnsItem></columns>
<rowsItem><index>0</index><row><formatIndex>2</formatIndex><c><c><f>3</f><tl><v8:item><v8:lang>ru</v8:lang><v8:content>Заголовок</v8:content></v8:item></tl></c></c></row></rowsItem>
<rowsItem><index>1</index><row><c><c><f>4</f><parameter>Сумма</parameter></c></c></row></rowsItem>
<height>2</height><vgRows>2</vgRows><merge><r>0</r><c>0</c><w>1</w></merge>
<namedItem xsi:type="NamedItemCells"><name>Строка</name><area><type>Rows</type><beginRow>1</beginRow><endRow>1</endRow><beginColumn>-1</beginColumn><endColumn>-1</endColumn></area></namedItem>
<line width="0" gap="false"><v8ui:style>None</v8ui:style></line><line width="2" gap="false"><v8ui:style>Solid</v8ui:style></line><font faceName="Arial" height="14" bold="true" italic="false" underline="false" strikeout="false"/>
<format><width>160</width></format><format><height>90</height></format><format><font>0</font><border>1</border><horizontalAlignment>Center</horizontalAlignment></format><format><border>0</border><backColor>#FFEEDD</backColor><fillType>Parameter</fillType></format></document>`);
    const file = path.join(dir, 'печать.bsl'), html = path.join(dir, 'вид', 'печать.html');
    fs.writeFileSync(file, `Функция Печать() Экспорт
	М = ПолучитьОбщийМакет("Лист"); Т = Новый ТабличныйДокумент; Т.Вывести(М.ПолучитьОбласть("R1"));
	С = М.ПолучитьОбласть("Строка"); С.Параметры.Сумма = 5; Т.Вывести(С);
	Т.Область("R2C2").ЦветФона = WebЦвета.Красный; Т.Область("R2C2").Текст = "код";
	Возврат Т;
КонецФункции`);
    const r = await cli('run', file, 'Печать', '--base', path.join(dir, 'src/cf'), '--html', html);
    assert.equal(r.code, 0, r.out + r.err);
    const page = fs.readFileSync(html, 'utf8');
    assert.match(page, /<col style="width:140px">/);
    assert.match(page, /<tr style="height:30px"><td colspan="2" style="font:bold 14pt[^"]*border-left:2px solid #000[^"]*text-align:center[^"]*">.*Заголовок/);
    assert.match(page, /<td style="background:#FFEEDD;text-align:right;[^"]*">5<\/td>|<td style="background:#FFEEDD;[^"]*">.*5</);
    assert.match(page, /<td style="background:red;[^"]*">код<\/td>/);
    assert.equal((await cli('eval', '1', '--html')).code, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('check: a background job is run for its errors', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-jobs-'));
  try {
    const cf = path.join(dir, 'src/cf'), put = (name, text) => {
      fs.mkdirSync(path.join(cf, 'CommonModules', name, 'Ext'), { recursive: true });
      fs.writeFileSync(path.join(cf, 'CommonModules', name + '.xml'), `<MetaDataObject><CommonModule><Properties><Name>${name}</Name><Server>true</Server></Properties></CommonModule></MetaDataObject>`);
      fs.writeFileSync(path.join(cf, 'CommonModules', name, 'Ext/Module.bsl'), text);
    };
    put('Зад', 'Процедура Счёт(Данные, Имя) Экспорт\n\tСообщить(Данные.Сумма);\nКонецПроцедуры\nПроцедура Своё(Флаг) Экспорт\n\tЕсли Флаг Тогда ВызватьИсключение "нет"; КонецЕсли;\nКонецПроцедуры');
    fs.writeFileSync(path.join(cf, 'Configuration.xml'), '<MetaDataObject><Configuration><Properties><Name>Т</Name></Properties><ChildObjects><CommonModule>Зад</CommonModule><CommonModule>Гл</CommonModule></ChildObjects></Configuration></MetaDataObject>');
    const method = (name, body, params = '') => `Процедура ${name}(${params}) Экспорт\n\tП = Новый Массив;\n${body}\nКонецПроцедуры\n`;
    put('Гл', method('НетПоля', 'П.Добавить(Новый Структура("Итог", 1)); П.Добавить("х");\nФоновыеЗадания.Выполнить("Зад.Счёт", П);')
      + method('Мало', 'П.Добавить(1);\nФоновыеЗадания.Выполнить("Зад.Счёт", П);') + method('НетМетода', 'ФоновыеЗадания.Выполнить("Зад.Опечатка");')
      + method('Хорошо', 'П.Добавить(Истина); З = ФоновыеЗадания.Выполнить("Зад.Своё", П); З.ОжидатьЗавершения();\nФоновыеЗадания.Выполнить("Зад.Счёт", М);\nЕсли Ф Тогда П.Добавить(1); КонецЕсли;\nФоновыеЗадания.Выполнить("Зад.Своё", П);', 'Ф, М'));
    const found = checkRuntime(openModule(path.join(cf, 'CommonModules/Гл/Ext/Module.bsl'))).errors.map((e) => [e.method, !!e.warning, e.message]);
    assert.deepEqual(found.map((x) => x.slice(0, 2)), [['НетПоля', true], ['Мало', true], ['НетМетода', false]]);
    assert.match(found[0][2], /^Фоновое задание «Зад.Счёт» завершится ошибкой: .*Поле объекта не обнаружено \(Сумма\)$/);
    assert.match(found[1][2], /Недостаточно фактических параметров/);
    assert.match(found[2][2], /Метод задания не найден/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('run: an unchecked exception fails even alongside a case that needs answers', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cases = path.join(dir, 'cases.json');
  const attempt = (...list) => {
    fs.writeFileSync(cases, JSON.stringify(list));
    return cli('run', MODULE, 'ЦенаСоСкидкой', '--cases', cases);
  };
  const raised = { args: { Цена: 200, Процент: 101 } };
  const missing = { args: { Цена: 200 } };
  const failure = await attempt(raised);
  assert.equal(failure.code, 1);
  assert.match(failure.out, /Скидка больше цены/);
  assert.doesNotMatch(failure.out, /Пройдено 0, не пройдено 0/);
  assert.equal((await attempt(missing, raised)).code, 1);
  assert.equal((await attempt(missing)).code, 3);
  assert.equal((await attempt({ ...raised, expect: { error: 'больше цены' } })).code, 0);
  assert.equal((await attempt({ args: { Цена: 200, Процент: 10 } })).code, 0);
});

test('eval rejects run-only flags before reading their values', async () => {
  for (const flag of ['--cases', '--arg', '--args', '--line', '--expr', '--var']) {
    const r = await cli('eval', '1+1', flag, '1');
    assert.equal(r.code, 2);
    assert.ok(r.err.includes(flag + ' доступен только для run'), r.err);
  }
});

test('api: diagnostics refer to the original fragment', () => {
  const fragment = openCode('Х = 1 / 0;');
  for (const check of [checkStatic, checkRuntime]) {
    assert.equal(check(fragment).errors[0].line, 1);
    assert.equal(check(openCode('\nХ = 1 / 0;')).errors[0].line, 2);
  }
});

test('check --run executes loose methods and statements', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'a.bsl'), 'Функция Тест()\nВозврат 1 / 0;\nКонецФункции');
  fs.writeFileSync(path.join(dir, 'b.bsl'), 'Х = 1 / 0;');
  const report = path.join(dir, 'report.json');
  const r = await cli('check', dir, '--run', '--report', 'json=' + report);
  assert.equal(r.code, 1, r.out + r.err);
  const { executed, issues } = JSON.parse(fs.readFileSync(report));
  assert.equal(executed, 2);
  assert.deepEqual(issues.map((e) => [e.line, e.rule]), [[2, 'execution'], [1, 'execution']]);
});

test('check: worker reuse preserves the extension set of each task', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ['One', 'Two']) {
    const root = path.join(dir, name);
    const mod = path.join(root, 'CommonModules', name);
    fs.mkdirSync(path.join(mod, 'Ext'), { recursive: true });
    fs.writeFileSync(path.join(root, 'Configuration.xml'), '<MetaDataObject><Configuration><Properties><Name>' + name + '</Name><ConfigurationExtensionPurpose>Customization</ConfigurationExtensionPurpose></Properties><ChildObjects><CommonModule>' + name + '</CommonModule></ChildObjects></Configuration></MetaDataObject>');
    fs.writeFileSync(mod + '.xml', '<MetaDataObject><CommonModule><Properties><Name>' + name + '</Name><Server>true</Server></Properties></CommonModule></MetaDataObject>');
    fs.writeFileSync(path.join(mod, 'Ext/Module.bsl'), 'Функция Тест()\nВозврат 1 / 0;\nКонецФункции');
  }
  const check = (jobs) => checkPaths({ paths: [dir], base: at('src/cf'), jobs });
  const one = await check(1), two = await check(2);
  assert.deepEqual(one.failures, []);
  assert.equal(one.issues.length, 2);
  assert.deepEqual(one.issues, two.issues);
});

test('code the dump does not have: what it was given is not known, the call is asked', async () => {
  const go = (body, mocks) => run(openCode('Функция Т()\n' + body + '\nКонецФункции'), { method: 'Т', mocks });
  for (const body of ['Н = Неопределено; Склад.Заполнить(Н); Возврат Н;', 'Н = 1; Х = Склад.Заполнить(Н); Возврат Н;', 'Н = 1; Чужая(Н); Возврат Н;',
    'Н = Новый Массив; Склад.Заполнить(Н); Возврат Н.Количество();', 'Н = Новый Массив; К = Н; Н.Добавить(1); Склад.Заполнить(Н); Возврат К;', 'Склад.Записать(); Возврат 5;'])
    assert.equal(go(body).status, 'needs-answers', body);
  assert.deepEqual(go('Н = 1; Склад.Заполнить(Н); Возврат Н;').questions.map((q) => [q.question, q.answer_in]), [['Склад.Заполнить(Н)', 'mocks.calls']]);
  const answered = go('Н = 1; Х = Склад.Остаток(Н); Возврат Н + Х;', { calls: { 'Склад.Остаток(Н)': 5 } });
  assert.deepEqual([answered.status, answered.value.display], ['done', '6']);
  assert.equal(go('Н = "а"; Сообщить(Н); Возврат ВРег(Н);').status, 'done');
  assert.deepEqual(checkRuntime(openCode('Процедура Т()\nН = Неопределено;\nСклад.Подготовить(Н);\nДля Каждого С Из Н Цикл КонецЦикла;\nКонецПроцедуры')).errors, []);
});

test('a method of a global common module is run', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mod = path.join(dir, 'CommonModules/Общий');
  fs.mkdirSync(path.join(mod, 'Ext'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Configuration.xml'), '<MetaDataObject><Configuration><Properties><Name>Т</Name></Properties><ChildObjects><CommonModule>Общий</CommonModule></ChildObjects></Configuration></MetaDataObject>');
  fs.writeFileSync(mod + '.xml', '<MetaDataObject><CommonModule><Properties><Name>Общий</Name><Global>true</Global><Server>true</Server></Properties></CommonModule></MetaDataObject>');
  fs.writeFileSync(path.join(mod, 'Ext/Module.bsl'), 'Процедура Удвоить(Ч) Экспорт\nЧ = Ч * 2;\nКонецПроцедуры');
  const r = run(openCode('Функция Т()\nН = 4; Удвоить(Н); Возврат Н;\nКонецФункции', { base: dir }), { method: 'Т' });
  assert.deepEqual([r.status, r.value.display], ['done', '8']);
});

test('a query: the presentation of a document, МоментВремени, УникальныйИдентификатор', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-shown-'));
  try {
    const put = (rel, text) => { const p = path.join(dir, 'src/cf', rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
    const doc = (name, title) => `<MetaDataObject><Document><Properties><Name>${name}</Name><Synonym><v8:item><v8:lang>ru</v8:lang><v8:content>${title}</v8:content></v8:item></Synonym></Properties><ChildObjects/></Document></MetaDataObject>`;
    put('Configuration.xml', '<MetaDataObject><Configuration><Properties><Name>Т</Name></Properties><ChildObjects><Document>Заказ</Document><Document>Счет</Document></ChildObjects></Configuration></MetaDataObject>');
    put('Documents/Заказ.xml', doc('Заказ', 'Заказ клиента'));
    put('Documents/Счет.xml', doc('Счет', 'Счет'));
    put('Documents/Счет/Ext/ManagerModule.bsl', 'Процедура ОбработкаПолученияПредставления(Данные, Представление, СтандартнаяОбработка)\nСтандартнаяОбработка = Ложь;\nПредставление = "Свой " + Данные.Номер;\nКонецПроцедуры');
    const id = '491894d5-b90d-11e4-8271-001e101f0864';
    const ask = (text, extra = {}) => run(openCode('Функция Т() Экспорт\nЗ = Новый Запрос("' + text + '");\nВ = З.Выполнить().Выбрать(); В.Следующий();\nВозврат Строка(В.Р);\nКонецФункции', { base: path.join(dir, 'src/cf') }),
      { method: 'Т', mocks: { tables: { 'Документ.Заказ': [{ Ссылка: 'Документ.Заказ.' + id, Номер: 'А-1', Дата: '31.01.2026 12:00:00' }], 'Документ.Счет': [{ Ссылка: 'Документ.Счет.1', Номер: '1', Дата: '31.01.2026', ...extra }] } } });
    const value = (text, extra) => { const r = ask(text, extra); assert.equal(r.status, 'done', JSON.stringify(r.questions)); return r.value.display; };
    assert.equal(value('ВЫБРАТЬ ПРЕДСТАВЛЕНИЕ(Т.Ссылка) КАК Р ИЗ Документ.Заказ КАК Т'), 'Заказ клиента А-1 от 31.01.2026 12:00:00');
    assert.equal(value('ВЫБРАТЬ УНИКАЛЬНЫЙИДЕНТИФИКАТОР(Т.Ссылка) КАК Р ИЗ Документ.Заказ КАК Т'), id);
    assert.equal(value('ВЫБРАТЬ КОЛИЧЕСТВО(*) КАК Р ИЗ Документ.Заказ КАК Т ВНУТРЕННЕЕ СОЕДИНЕНИЕ Документ.Заказ КАК Д ПО Т.МоментВремени = Д.МоментВремени'), '1');
    // The configuration makes this one itself: asked, not made up.
    const own = ask('ВЫБРАТЬ ПРЕДСТАВЛЕНИЕ(Т.Ссылка) КАК Р ИЗ Документ.Счет КАК Т');
    assert.equal(own.status, 'needs-answers');
    assert.ok(own.questions.some((q) => /Документ\.Счет\.Представление/.test(q.question)));
    assert.equal(value('ВЫБРАТЬ ПРЕДСТАВЛЕНИЕ(Т.Ссылка) КАК Р ИЗ Документ.Счет КАК Т', { Представление: 'Свой 1' }), 'Свой 1');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the tabular sections of a new object answer as 1C does', () => {
  // The answers are those of 1C 8.5.4 to the same code over a document of its own.
  const code = `Функция Т() Экспорт
Ч = "Сумма"; Р = ""; З = Документы.Заказ.СоздатьДокумент(); Т = З.Товары;
С = Т.Добавить(); Р = Р + "умолч=" + С[Ч] + ";номер=" + С.НомерСтроки;
С[Ч] = 5; С2 = Т.Добавить(); С2[Ч] = 7; Р = Р + ";итог=" + Т.Итог(Ч) + ";всего=" + Т.Количество();
Р = Р + ";равно=" + (ТипЗнч(Т) = Тип("ДокументТабличнаяЧасть.Заказ.Товары")) + (ТипЗнч(С) = Тип("ДокументТабличнаяЧастьСтрока.Заказ.Товары"));
В = Т.Выгрузить(); Р = Р + ";колонка0=" + В.Колонки[0].Имя + ";колонок=" + В.Колонки.Количество() + ";номер=" + В[1].НомерСтроки;
В = Т.Выгрузить(, Ч); Р = Р + ";с перечнем=" + В.Колонки.Количество();
В = Т.Выгрузить(); В.Колонки.Добавить("Лишняя"); В.Добавить()[Ч] = 9; Т.Загрузить(В); Р = Р + ";после загрузки=" + Т.Итог(Ч) + "/" + Т[2].НомерСтроки;
Т.Удалить(0); Р = Р + ";после удаления=" + Т[0].НомерСтроки;
Т[0][Ч] = "12"; Р = Р + ";строка в число=" + Т[0][Ч] + ТипЗнч(Т[0][Ч]);
Т[0].Сумма = "абв"; Р = Р + ";мусор в число=" + Т[0][Ч];
С3 = Т.Добавить(); Н = Т.Найти(0, Ч); Р = Р + ";найти 0=" + ?(Н = Неопределено, "нет", Н.НомерСтроки);
Попытка С3.НетТакого = 1; Исключение Р = Р + ";запись=" + КраткоеПредставлениеОшибки(ИнформацияОбОшибке()); КонецПопытки;
Попытка С3.НомерСтроки = 1; Исключение Р = Р + ";номер запись=" + КраткоеПредставлениеОшибки(ИнформацияОбОшибке()); КонецПопытки;
ЗаполнитьЗначенияСвойств(С3, Новый Структура("НетТакого,НомерСтроки," + Ч, 1, 77, 3)); Р = Р + ";заполнить=" + С3.НомерСтроки + "/" + С3[Ч];
Возврат Р;
КонецФункции`;
  const r = run(openCode(code, { base: at('src/cf') }), { method: 'Т' });
  assert.equal(r.status, 'done', JSON.stringify(r.questions));
  assert.equal(r.value.text, 'умолч=0;номер=1;итог=12;всего=2;равно=ДаДа;колонка0=НомерСтроки;колонок=5;номер=2;с перечнем=1;после загрузки=21/3;после удаления=1;строка в число=12Число;мусор в число=0;найти 0=1;'
    + 'запись=Поле объекта не обнаружено (НетТакого);номер запись=Поле объекта недоступно для записи (НомерСтроки);заполнить=3/3');
  // What a method not followed here did to the rows is not known.
  const filled = run(openCode('Функция Т() Экспорт\nЗ = Документы.Заказ.СоздатьДокумент(); З.Товары.Добавить(); З.Заполнить(Неопределено);\nВозврат З.Товары.Количество();\nКонецФункции', { base: at('src/cf') }), { method: 'Т' });
  assert.equal(filled.status, 'needs-answers');
});

test('the examples of the view are computed in full', () => {
  const module = openModule(at('src/cf/CommonModules/Просмотр/Ext/Module.bsl'));
  const mocks = JSON.parse(fs.readFileSync(at('view.json'), 'utf8'));
  for (const method of ['Продажи', 'ПродажиДеревом', 'НовыйЗаказ', 'Ответ', 'ПечатнаяФорма', 'Отчет']) {
    const args = /Заказ|Форма/.test(method) ? { Клиент: 'Справочник.Клиенты.Ромашка' } : {};
    assert.equal(run(module, { method, args, mocks }).status, 'done', method);
  }
});

test('the same message twice is shown twice', () => {
  const r = run(openCode('Функция Т() Экспорт\nДля Н = 1 По 2 Цикл Сообщить("а"); КонецЦикла;\nВозврат 1;\nКонецФункции'), { method: 'Т' });
  assert.deepEqual(r.effects.map((x) => x.text), ['а', 'а']);
});
