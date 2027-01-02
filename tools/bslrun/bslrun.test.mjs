import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main } from './bslrun.mjs';
import { openCode, openModule, run, evaluate, checkRuntime, checkStatic, checkPaths } from './api.mjs';
import { fsSource } from '../bsl-form-analysis/config-index.mjs';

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
<rowsItem><index>1</index><row><c><c><f>4</f><parameter>Сумма</parameter></c></c><c><i>3</i><c><f>5</f><tl><v8:item><v8:lang>ru</v8:lang><v8:content>знак</v8:content></v8:item></tl></c></c><c><i>4</i><c><f>6</f></c></c></row></rowsItem>
<height>2</height><vgRows>2</vgRows><merge><r>0</r><c>0</c><w>1</w></merge>
<namedItem xsi:type="NamedItemCells"><name>Строка</name><area><type>Rows</type><beginRow>1</beginRow><endRow>1</endRow><beginColumn>-1</beginColumn><endColumn>-1</endColumn></area></namedItem>
<line width="0" gap="false"><v8ui:style>None</v8ui:style></line><line width="2" gap="false"><v8ui:style>Solid</v8ui:style></line><font faceName="Arial" height="14" bold="true" italic="false" underline="false" strikeout="false"/>
<format><width>160</width></format><format><height>90</height></format><format><font>0</font><border>1</border><horizontalAlignment>Center</horizontalAlignment></format><format><border>0</border><backColor>#FFEEDD</backColor><fillType>Parameter</fillType></format><format><picIndex>1</picIndex></format><format><picIndex>2</picIndex></format><picture><index>0</index><picture ref="v8ui:Information"/></picture><picture><index>1</index><picture>iVBORw0KGgo=</picture></picture></document>`);
    const file = path.join(dir, 'печать.bsl'), html = path.join(dir, 'вид', 'печать.html');
    fs.writeFileSync(file, `Функция Печать() Экспорт
	М = ПолучитьОбщийМакет("Лист"); Т = Новый ТабличныйДокумент; Т.Вывести(М.ПолучитьОбласть("R1"));
	С = М.ПолучитьОбласть("Строка"); С.Параметры.Сумма = 5; Т.Вывести(С);
	Т.Область("R2C2").ЦветФона = WebЦвета.Красный; Т.Область("R2C2").Текст = "код"; Т.Область("R2C3").ЦветФона = ЦветаСтиля.ЦветФонаПодсказки; Т.Область("R2C3").Текст = "стиль";
	Возврат Т;
КонецФункции`);
    const r = await cli('run', file, 'Печать', '--base', path.join(dir, 'src/cf'), '--html', html);
    assert.equal(r.code, 0, r.out + r.err);
    const page = fs.readFileSync(html, 'utf8');
    assert.match(page, /<col style="width:140px">/);
    assert.match(page, /<tr style="height:30px"><td colspan="2" style="font:bold 14pt[^"]*border-left:2px solid #000[^"]*text-align:center[^"]*">.*Заголовок/);
    assert.match(page, /<td style="background:#FFEEDD;text-align:right;[^"]*">5<\/td>|<td style="background:#FFEEDD;[^"]*">.*5</);
    assert.match(page, /<td style="background:#FFFAD9;[^"]*">стиль<\/td>/);
    assert.match(page, /<td style="background:red;[^"]*">код<\/td>/);
    // The pictures of cells: a sign with the name of one of the library, the bytes of one kept in the template.
    assert.match(page, /<svg class="pic"[^>]*aria-label="Картинка Information"[\s\S]*?<\/svg>знак<\/td>/);
    assert.match(page, /<img class="pic"[^>]*src="data:image\/png;base64,iVBORw0KGgo=">/);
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
  assert.equal(go('Н = 1; Если Склад.Есть(Н) Тогда Возврат 7; КонецЕсли; Возврат 0;', { conditions: { 'Склад.Есть(Н)': true } }).status, 'done');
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
    // The configuration makes this one itself: its handler is run.
    assert.equal(value('ВЫБРАТЬ ПРЕДСТАВЛЕНИЕ(Т.Ссылка) КАК Р ИЗ Документ.Счет КАК Т'), 'Свой 1');
    assert.equal(value('ВЫБРАТЬ ПРЕДСТАВЛЕНИЕ(Т.Ссылка) КАК Р ИЗ Документ.Счет КАК Т', { Представление: 'Из данных' }), 'Из данных');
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

// A document posted by the code of its module over the tables of the mock. The facts of the platform (a new record,
// the fields of an unloaded set, a cell of a merged area) are those of 1C 8.3.27.
test('a dump on a file system that tells letter case is read by any spelling', () => {
  const tree = { r: ['Configuration.xml', 'Documents'], 'r/Documents': ['Заказ', 'Заказ.xml'], 'r/Documents/Заказ': ['Ext'], 'r/Documents/Заказ/Ext': ['ObjectModule.bsl'] };
  const gone = () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); }, has = (p) => { const at = p.lastIndexOf('/'); return (tree[p.slice(0, at)] || []).includes(p.slice(at + 1)) && !tree[p]; };
  const strict = { existsSync: has, readFileSync: (p) => (has(p) ? 'текст ' + p : gone()), readdirSync: (p, o) => (tree[p] || gone()).map((name) => (o ? { name, isDirectory: () => !!tree[p + '/' + name] } : name)) };
  const source = fsSource(strict, path.posix, 'r');
  assert.equal(source.read('', 'Documents/заказ.xml'), 'текст r/Documents/Заказ.xml');
  assert.equal(source.read('', 'Documents/ЗАКАЗ/Ext/ObjectModule.bsl'), 'текст r/Documents/Заказ/Ext/ObjectModule.bsl');
  assert.equal(source.read('', 'Documents/Счет.xml'), null);
  assert.deepEqual(source.list('', 'documents/заказ/ext'), ['ObjectModule.bsl']);
});
test('run: a document is written, posted and unposted over the tables', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-post-'));
  try {
    const cf = path.join(dir, 'cf'), put = (rel, text) => { const f = path.join(cf, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
    const field = (tag, name, type) => `<${tag} uuid="1"><Properties><Name>${name}</Name><Type><v8:Type>${type}</v8:Type></Type></Properties></${tag}>`;
    put('Configuration.xml', '<MetaDataObject><Configuration><Properties><Name>Т</Name></Properties><ChildObjects><Document>Заказ</Document><AccumulationRegister>Остатки</AccumulationRegister><InformationRegister>Статусы</InformationRegister><Subsystem>Продажи</Subsystem></ChildObjects></Configuration></MetaDataObject>');
    put('Subsystems/Продажи.xml', '<MetaDataObject><Subsystem uuid="1"><Properties><Name>Продажи</Name><IncludeInCommandInterface>false</IncludeInCommandInterface></Properties><ChildObjects/></Subsystem></MetaDataObject>');
    put('Documents/Заказ.xml', '<MetaDataObject><Document uuid="1"><Properties><Name>Заказ</Name><NumberType>String</NumberType><NumberLength>9</NumberLength><RegisterRecords><xr:Item xsi:type="xr:MDObjectRef">AccumulationRegister.Остатки</xr:Item></RegisterRecords></Properties><ChildObjects>'
      + field('Attribute', 'Сумма', 'xs:decimal') + '<TabularSection uuid="1"><Properties><Name>Товары</Name></Properties><ChildObjects>' + field('Attribute', 'Товар', 'xs:string') + field('Attribute', 'Количество', 'xs:decimal') + field('Attribute', 'Сумма', 'xs:decimal') + '</ChildObjects></TabularSection></ChildObjects></Document></MetaDataObject>');
    put('AccumulationRegisters/Остатки.xml', '<MetaDataObject><AccumulationRegister uuid="1"><Properties><Name>Остатки</Name><RegisterType>Balance</RegisterType></Properties><ChildObjects>' + field('Resource', 'Количество', 'xs:decimal') + field('Dimension', 'Товар', 'xs:string') + '</ChildObjects></AccumulationRegister></MetaDataObject>');
    put('InformationRegisters/Статусы.xml', '<MetaDataObject><InformationRegister uuid="1"><Properties><Name>Статусы</Name><InformationRegisterPeriodicity>Nonperiodical</InformationRegisterPeriodicity><WriteMode>Independent</WriteMode></Properties><ChildObjects>' + field('Dimension', 'Заказ', 'cfg:DocumentRef.Заказ') + field('Resource', 'Статус', 'xs:string') + '</ChildObjects></InformationRegister></MetaDataObject>');
    put('Documents/Заказ/Ext/ObjectModule.bsl', `Процедура ПередЗаписью(Отказ, РежимЗаписи, РежимПроведения)
	Сумма = Товары.Итог("Сумма");
	Если Сумма > 1000 Тогда Отказ = Истина; КонецЕсли;
	ДополнительныеСвойства.Вставить("Новый", ЭтоНовый());
КонецПроцедуры
Процедура ОбработкаПроведения(Отказ, РежимПроведения)
	З = Новый Запрос("ВЫБРАТЬ Т.Ссылка.Дата КАК Период, Т.Товар КАК Товар, СУММА(Т.Количество) КАК Количество ИЗ Документ.Заказ.Товары КАК Т ГДЕ Т.Ссылка = &С СГРУППИРОВАТЬ ПО Т.Ссылка.Дата, Т.Товар УПОРЯДОЧИТЬ ПО Товар");
	З.УстановитьПараметр("С", Ссылка);
	Движения.Остатки.Загрузить(З.Выполнить().Выгрузить());
	Д = Движения.Остатки.ДобавитьРасход(); Д.Период = Дата; Д.Товар = "Я"; Д.Количество = "7";
	Движения.Остатки.Записывать = Истина;
	М = РегистрыСведений.Статусы.СоздатьМенеджерЗаписи(); М.Заказ = Ссылка; М.Прочитать();
	Если НЕ М.Выбран() Тогда М.Заказ = Ссылка; М.Статус = "Проведён"; М.Записать(); КонецЕсли;
КонецПроцедуры
Процедура Удвоить() Экспорт
	Для Каждого С Из Товары Цикл С.Количество = С.Количество * 2; КонецЦикла;
КонецПроцедуры`);
    put('AccumulationRegisters/Остатки/Ext/RecordSetModule.bsl', `Процедура ПередЗаписью(Отказ, Замещение)
	Сообщить("Записей: " + Количество());
КонецПроцедуры`);
    const file = path.join(dir, 'т.bsl');
    fs.writeFileSync(file, `Функция Набор(Ссылка)
	Н = РегистрыНакопления.Остатки.СоздатьНаборЗаписей(); Н.Отбор.Регистратор.Установить(Ссылка); Н.Прочитать(); Возврат Н;
КонецФункции
Функция Провести(Ссылка) Экспорт
	О = Ссылка.ПолучитьОбъект(); О.Удвоить(); О.Записать(РежимЗаписиДокумента.Проведение); Р = "";
	Т = Набор(Ссылка).Выгрузить(); Для Каждого К Из Т.Колонки Цикл Р = Р + К.Имя + " "; КонецЦикла;
	Для Каждого С Из Т Цикл Р = Р + "|" + С.НомерСтроки + С.ВидДвижения + С.Товар + С.Количество + (С.Регистратор = Ссылка) + С.Активность; КонецЦикла;
	Возврат Р + "|" + Ссылка.Сумма + Ссылка.Проведен + О.ДополнительныеСвойства.Новый;
КонецФункции
Функция Отменить(Ссылка) Экспорт
	О = Ссылка.ПолучитьОбъект(); О.Записать(РежимЗаписиДокумента.Проведение); А = Набор(Ссылка).Количество(); О.Записать(РежимЗаписиДокумента.ОтменаПроведения);
	М = РегистрыСведений.Статусы.СоздатьМенеджерЗаписи(); М.Заказ = Ссылка; М.Прочитать();
	Возврат "" + А + "/" + Набор(Ссылка).Количество() + "/" + О.Проведен + "/" + М.Статус;
КонецФункции
Функция Отказать(Ссылка) Экспорт
	О = Ссылка.ПолучитьОбъект(); О.Товары[0].Сумма = 5000;
	Попытка О.Записать(РежимЗаписиДокумента.Проведение); Исключение Возврат "отказ " + Ссылка.Сумма + "/" + Набор(Ссылка).Количество() + "/" + О.Проведен; КонецПопытки;
КонецФункции
Функция Новый_(Ссылка) Экспорт
	О = Документы.Заказ.СоздатьДокумент(); Р = "" + О.ЭтоНовый() + О.Ссылка.Пустая() + О.Сумма + О.Проведен; О.Дата = '20260101'; С = О.Товары.Добавить(); С.Товар = "Б"; С.Количество = 1; С.Сумма = 3;
	О.Записать(РежимЗаписиДокумента.Проведение);
	Возврат Р + О.ЭтоНовый() + О.Движения.Остатки.Количество() + О.Ссылка.Сумма + О.Ссылка.Товары.Количество() + (О.Ссылка = Ссылка);
КонецФункции
Функция Копия(Ссылка) Экспорт
	О = Документы.Заказ.СоздатьДокумент(); ЗаполнитьЗначенияСвойств(О, Ссылка, , "Номер"); Стр = Новый Структура("Сумма, Ссылка, Нет", 1, 2, 3); ЗаполнитьЗначенияСвойств(Стр, Ссылка);
	Возврат "" + (О.Дата = Ссылка.Дата) + (О.Номер = "1") + О.Ссылка.Пустая() + О.Товары.Количество() + Стр.Сумма + (Стр.Ссылка = Ссылка) + Стр.Нет;
КонецФункции
Функция Запрос_(Текст, П)
	З = Новый Запрос(Текст); З.УстановитьПараметр("П", П);
	Попытка Возврат "" + З.Выполнить().Выгрузить().Количество(); Исключение Возврат СтрПолучитьСтроку(ИнформацияОбОшибке().Причина.Описание, 1); КонецПопытки;
КонецФункции
Функция Параметры_(Ссылка) Экспорт
	О = Ссылка.ПолучитьОбъект(); М = Новый Массив; М.Добавить(О); Мс = Новый Массив; Мс.Добавить(Ссылка); Р = "ВЫБРАТЬ Д.Ссылка ИЗ Документ.Заказ КАК Д ГДЕ Д.Ссылка = &П"; В = "ВЫБРАТЬ Д.Ссылка ИЗ Документ.Заказ КАК Д ГДЕ Д.Ссылка В (&П)";
	Возврат Запрос_(Р, Ссылка) + "|" + Запрос_(Р, О) + "|" + Запрос_(Р, Мс) + "|" + Запрос_(Р, 1) + "|" + Запрос_(В, Мс) + "|" + Запрос_(В, М) + "|" + Запрос_("ВЫБРАТЬ &П", О) + "|" + Запрос_("ВЫБРАТЬ 1", О);
КонецФункции
Функция Платформа(Ссылка) Экспорт
	О = Ссылка.ПолучитьОбъект(); Н = О.Движения.Остатки; С = Н.Добавить();
	Р = "" + Н.Записывать + Н.Выбран() + С.Активность + С.ВидДвижения + С.НомерСтроки + (С.Регистратор = Неопределено) + О.Движения.Количество() + (О.Движения.Найти("Нет") = Неопределено) + (О.Движения[0] = Н);
	Р = Р + "|" + Метаданные.Документы.Заказ.Движения.Содержит(Метаданные.РегистрыНакопления.Остатки) + Метаданные.Документы.Заказ.Движения.Содержит(Метаданные.РегистрыСведений.Статусы);
	Для Каждого П Из Метаданные.Подсистемы Цикл Р = Р + П.Имя + П.ВключатьВКомандныйИнтерфейс + П.Подсистемы.Количество(); КонецЦикла;
	М = Новый МенеджерВременныхТаблиц; З = Новый Запрос("ВЫБРАТЬ 1 КАК А ПОМЕСТИТЬ ВТ"); З.МенеджерВременныхТаблиц = М; З.УстановитьПараметр("Аб", 5); З.Выполнить();
	Р = Р + "|" + (М.Таблицы.Найти("ВТ") = Неопределено) + (М.Таблицы.Найти("Другая") = Неопределено) + З.Параметры.Свойство("аб") + З.Параметры.Аб;
	Х = Новый(Тип("ДокументСсылка.Заказ")); Мс = Новый Массив; Мс.Добавить(3); Мс = Новый(Тип("Массив"), Мс); Р = Р + "|" + Х.Пустая() + Мс.Количество() + Х.УникальныйИдентификатор();
	Т = Новый ТабличныйДокумент; Т.Область(2, 2, 3, 4).Объединить(); Т.Область(2, 2, 2, 2).Текст = "А";
	Возврат Р + "|" + Т.Область(2, 3).Текст + "[" + Т.Область(2, 3, 2, 3).Текст + Т.Область("R2C3").Текст + "]";
КонецФункции`);
    const id = 'Документы.Заказ.11111111-1111-4111-8111-111111111111', mocks = path.join(dir, 'm.json');
    fs.writeFileSync(mocks, JSON.stringify({ tables: {
      'Документ.Заказ': [{ Ссылка: id, Номер: '1', Дата: '2026-08-04T10:00:00', Проведен: false, Сумма: 0, ПометкаУдаления: false }],
      'Документ.Заказ.Товары': [{ Ссылка: id, НомерСтроки: 2, Товар: 'А', Количество: 3, Сумма: 15 }, { Ссылка: id, НомерСтроки: 1, Товар: 'Б', Количество: 2, Сумма: 10 }],
      'РегистрНакопления.Остатки': [], 'РегистрСведений.Статусы': [] } }));
    const of = async (method, more = mocks) => { const r = await cli('run', file, method, '--base', cf, '--arg', 'Ссылка=' + id, '--mocks', more); return { code: r.code, value: (/^= (.*)$/m.exec(r.out) || [])[1], out: r.out + r.err }; };
    const posted = await of('Провести');
    assert.equal(posted.value, 'Период Регистратор НомерСтроки Активность ВидДвижения Товар Количество МоментВремени |1ПриходА6ДаДа|2ПриходБ4ДаДа|3РасходЯ7ДаДа|25ДаНет', posted.out);
    assert.equal(posted.code, 0);
    assert.match(posted.out, /Записей: 3/);
    // As in 1C 8.3.27: the reference and the tabular sections are not copied into an object; an object is no value of a query.
    const copied = await of('Копия'); assert.equal(copied.value, 'ДаНетДа00Да3', copied.out);
    const compared = 'Неверные параметры в операции сравнения. Нельзя сравнивать поля';
    const params = await of('Параметры_'); assert.equal(params.value, `1|{(1, 55)}: ${compared}|{(1, 55)}: ${compared}|0|1|{(1, 58)}: Неверные параметры|{(1, 9)}: Неверные параметры|1`, params.out);
    assert.match(posted.out, /\[записано в таблицы мока\] Документ\.Заказ: проведение/);
    assert.equal((await of('Отменить')).value, '3/0/Нет/Проведён');
    assert.equal((await of('Отказать')).value, 'отказ 0/0/Нет');
    assert.equal((await of('Новый_')).value, 'ДаДа0НетНет231Нет');
    assert.equal((await of('Платформа')).value, 'НетНетДаПриход0Да1ДаДа|ДаНетПродажиНет0|НетДаДа5|Да300000000-0000-0000-0000-000000000000|А[]');
    // The table of the document is not given: it is asked.
    fs.writeFileSync(mocks, JSON.stringify({ tables: { 'РегистрНакопления.Остатки': [] } }));
    const asked = await of('Провести');
    assert.equal(asked.code, 3);
    assert.match(asked.out, /Таблица запроса: Документ\.Заказ -> mocks\.tables/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// The order, the texts and the numbers are those 1C 8.3.27 gave for the same configuration.
test('run: subscriptions to events, refusals and numbers go as in 1C', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-subs-'));
  try {
    const cf = path.join(dir, 'cf'), put = (rel, text) => { const f = path.join(cf, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
    const field = (tag, name, type, more = '') => `<${tag} uuid="1"><Properties><Name>${name}</Name>${more}<Type><v8:Type>${type}</v8:Type></Type></Properties></${tag}>`;
    const subs = [['БПередЗаписью', 'BeforeWrite', 'cfg:DocumentObject.Заказ', 'ПередЗаписьюДок'], ['АПередЗаписью', 'BeforeWrite', 'cfg:DefinedType.Документы', 'ПередЗаписьюДок2'], ['ПриЗаписи', 'OnWrite', 'cfg:DocumentObject', 'ПриЗаписи'],
      ['Проведение', 'Posting', 'cfg:DocumentObject.Заказ', 'Проведение'], ['Номер', 'OnSetNewNumber', 'cfg:DocumentObject.Заказ', 'Номер'], ['Набор', 'BeforeWrite', 'cfg:AccumulationRegisterRecordSet.Остатки', 'Набор'],
      ['Чужая', 'BeforeWrite', 'cfg:DocumentObject.Счёт', 'ПередЗаписьюДок']];
    put('Configuration.xml', '<MetaDataObject><Configuration><Properties><Name>Т</Name></Properties><ChildObjects><CommonModule>События</CommonModule>' + subs.map(([n]) => `<EventSubscription>${n}</EventSubscription>`).join('')
      + '<DefinedType>Документы</DefinedType><Document>Заказ</Document><AccumulationRegister>Остатки</AccumulationRegister></ChildObjects></Configuration></MetaDataObject>');
    for (const [name, event, source, method] of subs) put('EventSubscriptions/' + name + '.xml', `<MetaDataObject><EventSubscription uuid="1"><Properties><Name>${name}</Name><Source><v8:Type>${source}</v8:Type></Source><Event>${event}</Event><Handler>CommonModule.События.${method}</Handler></Properties></EventSubscription></MetaDataObject>`);
    put('DefinedTypes/Документы.xml', '<MetaDataObject><DefinedType uuid="1"><Properties><Name>Документы</Name><Type><v8:Type>cfg:DocumentObject.Заказ</v8:Type></Type></Properties></DefinedType></MetaDataObject>');
    put('CommonModules/События.xml', '<MetaDataObject><CommonModule uuid="1"><Properties><Name>События</Name><Server>true</Server></Properties></CommonModule></MetaDataObject>');
    put('CommonModules/События/Ext/Module.bsl', `Процедура След(О, Имя) Экспорт
	Сообщить(Имя + ?(О.ДополнительныеСвойства.Свойство("Отказ") И О.ДополнительныеСвойства.Отказ = Имя, "!", ""));
КонецПроцедуры
Процедура ПередЗаписьюДок(Источник, Отказ, РежимЗаписи, РежимПроведения) Экспорт
	След(Источник, "Б"); Если Источник.ДополнительныеСвойства.Свойство("Отказ") И Источник.ДополнительныеСвойства.Отказ = "Б" Тогда Отказ = Истина; КонецЕсли;
КонецПроцедуры
Процедура ПередЗаписьюДок2(Источник, Отказ, РежимЗаписи, РежимПроведения) Экспорт
	След(Источник, "А" + ?(Отказ, "(отказано)", ""));
КонецПроцедуры
Процедура ПриЗаписи(Источник, Отказ) Экспорт
	След(Источник, "ПриЗаписи" + Источник.Проведен + Источник.ЭтоНовый());
КонецПроцедуры
Процедура Проведение(Источник, Отказ, РежимПроведения) Экспорт
	След(Источник, "Проведение" + Источник.Движения.Остатки.Количество());
КонецПроцедуры
Процедура Номер(Источник, СтандартнаяОбработка, Префикс) Экспорт
	Префикс = "Я" + Префикс; Сообщить("Номер");
КонецПроцедуры
Процедура Набор(Источник, Отказ, Замещение) Экспорт
	Сообщить("Набор" + Источник.Количество());
КонецПроцедуры`);
    put('Documents/Заказ.xml', '<MetaDataObject><Document uuid="1"><Properties><Name>Заказ</Name><Synonym><v8:item><v8:lang>ru</v8:lang><v8:content>Заказ клиента</v8:content></v8:item></Synonym><NumberType>String</NumberType><NumberLength>9</NumberLength><NumberPeriodicity>Year</NumberPeriodicity><CheckUnique>true</CheckUnique><Autonumbering>true</Autonumbering><RegisterRecordsDeletion>AutoDelete</RegisterRecordsDeletion><RegisterRecords><xr:Item xsi:type="xr:MDObjectRef">AccumulationRegister.Остатки</xr:Item></RegisterRecords></Properties><ChildObjects>'
      + field('Attribute', 'Сумма', 'xs:decimal', '<FillChecking>ShowError</FillChecking>') + '</ChildObjects></Document></MetaDataObject>');
    put('Documents/Заказ/Ext/ObjectModule.bsl', `Процедура ПередЗаписью(Отказ, РежимЗаписи, РежимПроведения)
	События.След(ЭтотОбъект, "м"); Если ДополнительныеСвойства.Свойство("Отказ") И ДополнительныеСвойства.Отказ = "м" Тогда Отказ = Истина; КонецЕсли;
КонецПроцедуры
Процедура ПриУстановкеНовогоНомера(СтандартнаяОбработка, Префикс)
	Префикс = "М";
КонецПроцедуры
Процедура ОбработкаПроведения(Отказ, РежимПроведения)
	Д = Движения.Остатки.ДобавитьПриход(); Д.Количество = Сумма; Движения.Остатки.Записывать = Истина;
КонецПроцедуры
Процедура ОбработкаУдаленияПроведения(Отказ)
	Сообщить("Удаление" + Проведен);
КонецПроцедуры`);
    put('AccumulationRegisters/Остатки.xml', '<MetaDataObject><AccumulationRegister uuid="1"><Properties><Name>Остатки</Name><RegisterType>Balance</RegisterType></Properties><ChildObjects>' + field('Resource', 'Количество', 'xs:decimal') + '</ChildObjects></AccumulationRegister></MetaDataObject>');
    const file = path.join(dir, 'т.bsl');
    fs.writeFileSync(file, `Функция Заказ(Сумма, Отказ = "")
	О = Документы.Заказ.СоздатьДокумент(); О.Дата = '20260101'; О.Сумма = Сумма; Если Отказ <> "" Тогда О.ДополнительныеСвойства.Вставить("Отказ", Отказ); КонецЕсли; Возврат О;
КонецФункции
Функция Весь() Экспорт
	О = Заказ(5); О.Записать(РежимЗаписиДокумента.Проведение); Р = О.Номер + О.Проведен;
	Сообщить("--"); О.Записать(РежимЗаписиДокумента.ОтменаПроведения); О2 = Заказ(6); О2.Записать(); Возврат Р + О.Проведен + О2.Номер;
КонецФункции
Функция Отказы(Кто) Экспорт
	О = Заказ(5, Кто); Попытка О.Записать(); Возврат "записан"; Исключение Возврат ИнформацияОбОшибке().Причина.Описание + О.ЭтоНовый() + О.Номер; КонецПопытки;
КонецФункции
Функция Прочее() Экспорт
	О = Заказ(0); Р = "" + О.ПроверитьЗаполнение(); О.Сумма = 3; Р = Р + О.ПроверитьЗаполнение(); О.Записать(РежимЗаписиДокумента.Проведение);
	К = О.Скопировать(); Р = Р + "|" + К.Сумма + К.Номер + К.ЭтоНовый() + К.Проведен; К.Дата = '20260102'; К.Номер = О.Номер;
	Попытка К.Записать(); Исключение Р = Р + "|" + ИнформацияОбОшибке().Причина.Описание; КонецПопытки;
	О.УстановитьПометкуУдаления(Истина); Р = Р + "|" + О.Проведен + О.ПометкаУдаления;
	С = О.Ссылка; О.Удалить(); Возврат Р + "|" + (С.ПолучитьОбъект() = Неопределено);
КонецФункции`);
    const mocks = path.join(dir, 'm.json'), data = { tables: { 'Документ.Заказ': [], 'РегистрНакопления.Остатки': [] } };
    fs.writeFileSync(mocks, JSON.stringify(data));
    const of = async (method, ...more) => { const r = await cli('run', file, method, '--base', cf, '--mocks', mocks, '--json', ...more); const o = JSON.parse(r.out); return { value: o.value && o.value.text, said: o.effects.filter((e) => e.kind === 'message').map((e) => e.text).join(' '), all: r.out, effects: o.effects }; };
    const whole = await of('Весь');
    assert.equal(whole.value, 'ЯМ0000001ДаНетЯМ0000002', whole.all);
    assert.equal(whole.said, 'м Б А Номер ПриЗаписиДаНет Проведение1 Набор1 -- м Б А УдалениеДа Набор0 ПриЗаписиНетНет м Б А Номер ПриЗаписиНетНет');
    // The module refused: the subscriptions are not called; a subscription refused: the next ones are.
    const own = await of('Отказы', '--arg', 'Кто=м'); assert.deepEqual([own.value, own.said], ['Не удалось записать: "Заказ клиента"!Да', 'м!'], own.all);
    const other = await of('Отказы', '--arg', 'Кто=Б'); assert.deepEqual([other.value, other.said], ['Не удалось записать: "Заказ клиента"!Да', 'м Б! А(отказано)'], other.all);
    assert.ok(other.effects.some((e) => e.kind === 'refused' && /подписка БПередЗаписью/.test(e.text)), other.all);
    const rest = await of('Прочее');
    assert.equal(rest.value, 'НетДа|3ДаНет|Значение "ЯМ0000001" поля "Номер" не уникально|НетДа|Да', rest.all);
    assert.match(rest.said, /^Поле "Сумма" не заполнено /);
    fs.writeFileSync(mocks, JSON.stringify({ ...data, subscriptions: { АПередЗаписью: false } }));
    assert.match((await of('Весь')).said, /^м Б Номер /);
    fs.writeFileSync(mocks, JSON.stringify({ ...data, subscriptions: false }));
    assert.match((await of('Весь')).said, /^м -- м /);
    fs.writeFileSync(mocks, JSON.stringify({ ...data, subscriptions: { '*': false, Номер: true } }));
    assert.match((await of('Весь')).said, /^м Номер -- м /);
    // Data made from a base: absent tables are empty, constants, options with parameters, value storages, identifiers of metadata.
    put('FunctionalOptions/Вариант.xml', '<MetaDataObject><FunctionalOption uuid="1"><Properties><Name>Вариант</Name><Location>InformationRegister.Настройки.Resource.Значение</Location></Properties></FunctionalOption></MetaDataObject>');
    put('FunctionalOptionsParameters/Чей.xml', '<MetaDataObject><FunctionalOptionsParameter uuid="1"><Properties><Name>Чей</Name><Use><xr:Item xsi:type="xr:MDObjectRef">InformationRegister.Настройки.Dimension.Ключ</xr:Item></Use></Properties></FunctionalOptionsParameter></MetaDataObject>');
    put('InformationRegisters/Настройки.xml', '<MetaDataObject><InformationRegister uuid="1"><Properties><Name>Настройки</Name><InformationRegisterPeriodicity>Nonperiodical</InformationRegisterPeriodicity><WriteMode>Independent</WriteMode></Properties><ChildObjects>' + field('Dimension', 'Ключ', 'xs:string') + field('Resource', 'Значение', 'xs:decimal') + '</ChildObjects></InformationRegister></MetaDataObject>');
    // The time given holds in the compiled engine too: it looks at the clock, not only at the steps.
    const endless = path.join(dir, 'в.bsl');
    fs.writeFileSync(endless, 'Функция Вечно() Экспорт\n\tПока Истина Цикл Х = 1; КонецЦикла;\nКонецФункции');
    const began = Date.now(), stopped = await cli('run', endless, 'Вечно', '--seconds', '1', '--steps', '2000000000');
    assert.match(stopped.out + stopped.err, /превышено время выполнения: 1 с/);
    assert.ok(Date.now() - began < 8000, 'stopped after ' + (Date.now() - began) + ' ms');
    const made = path.join(dir, 'д.bsl');
    fs.writeFileSync(made, `Функция Данные() Экспорт
	З = Новый Запрос("ВЫБРАТЬ Н.Ключ ИЗ РегистрСведений.Настройки КАК Н"); Р = "" + З.Выполнить().Пустой();
	Р = Р + Константы.Срок.Получить(); Константы.Срок.Установить(8); Р = Р + Константы.Срок.Получить();
	Р = Р + "|" + ПолучитьФункциональнуюОпцию("Вариант", Новый Структура("Чей", "а")) + "|" + ПараметрыСеанса.Склад.Получить().Количество() + ПривилегированныйРежим();
	Возврат Р + "|" + РегистрыНакопления.Остатки.СоздатьНаборЗаписей().Метаданные().Имя + Метаданные.РегистрыНакопления.Остатки.СтандартныеРеквизиты.Регистратор.Тип.СодержитТип(Тип("ДокументСсылка.Заказ")) + (Метаданные.Документы.Заказ.РасширениеКонфигурации() = Неопределено);
КонецФункции`);
    const given = async (tables) => { fs.writeFileSync(mocks, JSON.stringify({ emptyTables: true, data: { 'ПараметрыСеанса.Склад': { $qfcTyped: 'storage', value: { $qfcTyped: 'table', columns: ['А'], rows: [{ А: 1 }] } } }, tables: { Константы: [{ Срок: 5 }], ...tables } }));
      const r = await cli('run', made, 'Данные', '--base', cf, '--mocks', mocks, '--json'); return { ...JSON.parse(r.out), all: r.out }; };
    const absent = await given({}); assert.equal(absent.value.text, 'Да58|0|1Нет|ОстаткиДаДа', absent.all);
    assert.ok(absent.effects.some((e) => e.kind === 'assumed' && /РегистрСведений\.Настройки/.test(e.text)), absent.all);
    const kept = await given({ 'РегистрСведений.Настройки': [{ Ключ: 'а', Значение: 7 }] }); assert.equal(kept.value.text, 'Нет58|7|1Нет|ОстаткиДаДа', kept.all);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('run: what the posting of a real document of a big configuration asked of the interpreter', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-post-'));
  try {
    const cf = path.join(dir, 'cf'), put = (rel, text) => { const f = path.join(cf, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
    const type = (t, more = '') => `<Type><v8:Type>${t}</v8:Type>${more}</Type>`;
    const field = (tag, name, t, more = '') => `<${tag} uuid="1"><Properties><Name>${name}</Name>${type(t, more)}</Properties></${tag}>`;
    const DAY = '<v8:DateQualifiers><v8:DateFractions>Date</v8:DateFractions></v8:DateQualifiers>', TIME = DAY.replace('>Date<', '>Time<'), TEN = '<v8:StringQualifiers><v8:Length>3</v8:Length><v8:AllowedLength>Variable</v8:AllowedLength></v8:StringQualifiers>';
    put('Configuration.xml', '<MetaDataObject><Configuration><Properties><Name>Т</Name><DefaultLanguage>Language.Русский</DefaultLanguage><CompatibilityMode>Version8_3_24</CompatibilityMode></Properties><ChildObjects><Language>Русский</Language><Constant>Хранилище</Constant><Constant>Срок</Constant>'
      + '<Enum>Показатели</Enum><Catalog>Ключи</Catalog><Document>Заказ</Document><AccumulationRegister>План</AccumulationRegister><InformationRegister>Аналитика</InformationRegister><InformationRegister>Пустой</InformationRegister></ChildObjects></Configuration></MetaDataObject>');
    put('Languages/Русский.xml', '<MetaDataObject><Language uuid="1"><Properties><Name>Русский</Name><LanguageCode>ru</LanguageCode></Properties></Language></MetaDataObject>');
    put('Constants/Хранилище.xml', '<MetaDataObject><Constant uuid="1"><Properties><Name>Хранилище</Name>' + type('v8:ValueStorage') + '</Properties></Constant></MetaDataObject>');
    put('Constants/Хранилище/Ext/ValueManagerModule.bsl', 'Функция Настройки() Экспорт\n\tХ = Константы.Хранилище.Получить().Получить(); Возврат ?(Х = Неопределено, "пусто", Х);\nКонецФункции');
    put('Constants/Срок.xml', '<MetaDataObject><Constant uuid="1"><Properties><Name>Срок</Name>' + type('xs:decimal') + '</Properties></Constant></MetaDataObject>');
    put('Enums/Показатели.xml', '<MetaDataObject><Enum uuid="1"><Properties><Name>Показатели</Name></Properties><ChildObjects><EnumValue uuid="1"><Properties><Name>Заказано</Name></Properties></EnumValue><EnumValue uuid="1"><Properties><Name>Оформлено</Name></Properties></EnumValue></ChildObjects></Enum></MetaDataObject>');
    put('Catalogs/Ключи.xml', '<MetaDataObject><Catalog uuid="1"><Properties><Name>Ключи</Name></Properties><ChildObjects></ChildObjects></Catalog></MetaDataObject>');
    // The descriptor of a real export: InternalInfo stands before Properties.
    put('Documents/Заказ.xml', '<MetaDataObject><Document uuid="1"><InternalInfo><xr:GeneratedType name="DocumentObject.Заказ" category="Object"/></InternalInfo><Properties><Name>Заказ</Name><Posting>Allow</Posting></Properties><ChildObjects>'
      + field('Attribute', 'Отгрузка', 'xs:dateTime', DAY) + field('Attribute', 'Время', 'xs:dateTime', TIME) + field('Attribute', 'Коротко', 'xs:string', TEN)
      + '<TabularSection uuid="1"><InternalInfo><xr:GeneratedType name="DocumentTabularSection.Заказ.Товары" category="TabularSection"/></InternalInfo><Properties><Name>Товары</Name></Properties><ChildObjects>' + field('Attribute', 'Количество', 'xs:decimal') + '</ChildObjects></TabularSection></ChildObjects></Document></MetaDataObject>');
    put('AccumulationRegisters/План.xml', '<MetaDataObject><AccumulationRegister uuid="1"><Properties><Name>План</Name><RegisterType>Balance</RegisterType></Properties><ChildObjects>' + field('Dimension', 'Показатель', 'cfg:EnumRef.Показатели') + field('Resource', 'Сумма', 'xs:decimal') + field('Attribute', 'День', 'xs:dateTime', DAY) + '</ChildObjects></AccumulationRegister></MetaDataObject>');
    for (const [name, more] of [['Аналитика', field('Dimension', 'Кто', 'xs:string') + field('Dimension', 'Где', 'xs:string') + field('Resource', 'Ключ', 'cfg:CatalogRef.Ключи')], ['Пустой', field('Dimension', 'А', 'xs:string') + field('Resource', 'Б', 'xs:decimal')]]) put('InformationRegisters/' + name + '.xml', '<MetaDataObject><InformationRegister uuid="1"><Properties><Name>' + name + '</Name><InformationRegisterPeriodicity>Nonperiodical</InformationRegisterPeriodicity><WriteMode>Independent</WriteMode></Properties><ChildObjects>' + more + '</ChildObjects></InformationRegister></MetaDataObject>');
    const cases = {
      // A date keeps the part its type has, a string its length (1C 8.3.27).
      Части: ['О = Документы.Заказ.СоздатьДокумент(); Д = Дата(2026, 10, 30, 17, 31, 9); О.Отгрузка = Д; О.Время = Д; О.Коротко = "12345"; Н = РегистрыНакопления.План.СоздатьНаборЗаписей(); С = Н.Добавить(); С.День = Д; К = Новый ОписаниеТипов("Дата", , , Новый КвалификаторыДаты(ЧастиДаты.Время)); Ф = "ДФ=yyyyMMddHHmmss";'
        + ' Возврат Формат(О.Отгрузка, Ф) + "|" + Формат(О.Время, Ф) + "|" + О.Коротко + "|" + Формат(С.День, Ф) + "|" + Формат(К.ПривестиЗначение(Д), Ф);', '20261030000000|00010101173109|123|20261030000000|00010101173109'],
      // Перечисление.X is a table of its values; ЗНАЧЕНИЕ() of a query is the same reference as in the code.
      Перечисление: ['З = Новый Запрос("ВЫБРАТЬ П.Ссылка КАК П, П.Порядок КАК Н ИЗ Перечисление.Показатели КАК П ГДЕ П.Ссылка В (ЗНАЧЕНИЕ(Перечисление.Показатели.Оформлено))"); Т = З.Выполнить().Выгрузить(); Возврат "" + Т.Количество() + Т[0].Н + XMLСтрока(Т[0].П) + (Т[0].П = Перечисления.Показатели.Оформлено) + Перечисления.Показатели.Индекс(Т[0].П);', '11ОформленоДа1'],
      // A set written to a register the data do not have is read back; its filter by index and in a loop.
      Набор: ['Н = РегистрыСведений.Аналитика.СоздатьНаборЗаписей(); Н.Отбор.Кто.Установить("я"); С = Н.Добавить(); С.Кто = "я"; Н.Записать(Ложь); М = РегистрыСведений.Аналитика.СоздатьНаборЗаписей(); М.Отбор.Кто.Установить("я"); М.Прочитать();'
        + ' Имена = ""; Для Каждого Эл Из М.Отбор Цикл Имена = Имена + Эл.Имя + Эл.Использование; КонецЦикла; Возврат "" + М.Количество() + М.Отбор.Количество() + М.Отбор[1].Имя + Имена;', '12ГдеКтоДаГдеНет'],
      // An empty register gives ВЫБРАТЬ * its columns: the parts of ОБЪЕДИНИТЬ agree.
      Звезда: ['З = Новый Запрос("ВЫБРАТЬ Т.* ИЗ РегистрСведений.Пустой КАК Т ОБЪЕДИНИТЬ ВСЕ ВЫБРАТЬ ""а"", 2"); Т = З.Выполнить().Выгрузить(); Возврат "" + Т.Количество() + Т[0].А + Т[0].Б;', '1а2'],
      // What the postings of six more documents asked (each answer checked in 1C 8.3.27).
      Строки: ['Н = РегистрыНакопления.План.СоздатьНаборЗаписей(); С = Н.Добавить(); О = Документы.Заказ.СоздатьДокумент(); Возврат Строка(Н) + "|" + Строка(С) + "|" + Строка(О.Товары) + "|" + Строка(Новый ТаблицаЗначений) + "|" + ТипЗнч(С.Показатель) + "|" + ТипЗнч(Н);',
        'РегистрНакопленияНаборЗаписей.План|РегистрНакопленияЗапись.План|ДокументТабличнаяЧасть.Заказ.Товары|ТаблицаЗначений|Показатели|Регистр накопления набор записей: План'],
      Поиск: ['С = Справочники.Ключи; Возврат "" + С.НайтиПоНаименованию("ябвг о").Код + С.НайтиПоНаименованию("Ябвг", Истина).Код + С.НайтиПоНаименованию("вг").Пустая() + С.НайтиПоНаименованию("", Истина).Пустая() + С.НайтиПоНаименованию("Ябвг ", Истина).Код + С.НайтиПоКоду("1 ").Наименование + С.НайтиПоКоду(2).Код + С.НайтиПоКоду("3").Пустая();', '12ДаДа2Ябвг один2Да'],
      ПоискОшибка: ['Попытка Х = Справочники.Ключи.НайтиПоРеквизиту("Наименование", "а"); Возврат "нет"; Исключение Возврат КраткоеПредставлениеОшибки(ИнформацияОбОшибке()); КонецПопытки;', 'Неверно указан реквизит'],
      Знак: ['Н = РегистрыНакопления.План.СоздатьНаборЗаписей(); С = Н.Добавить(); С.ВидДвижения = ВидДвиженияНакопления.Расход; С.Сумма = 5; З = Новый Запрос("ВЫБРАТЬ Т.ВидДвижения КАК Вид, Т.Сумма КАК С ПОМЕСТИТЬ П ИЗ &Т КАК Т; ВЫБРАТЬ СУММА(ВЫБОР КОГДА Т.Вид = ЗНАЧЕНИЕ(ВидДвиженияНакопления.Расход) ТОГДА -(Т.С + 1) ИНАЧЕ Т.С КОНЕЦ) КАК С ИЗ П КАК Т"); З.УстановитьПараметр("Т", Н.Выгрузить());'
        + ' Возврат "" + З.Выполнить().Выгрузить()[0].С;', '-6'],
      ТипыЗвезды: ['З = Новый Запрос("ВЫБРАТЬ ПЕРВЫЕ 0 * ПОМЕСТИТЬ П ИЗ РегистрСведений.Пустой КАК Т; ВЫБРАТЬ Т.А КАК А, Т.Б КАК Б ИЗ П КАК Т"); К = З.Выполнить().Выгрузить().Колонки; Возврат "" + К.А.ТипЗначения.СодержитТип(Тип("Строка")) + К.Б.ТипЗначения.СодержитТип(Тип("Число")) + К.А.ТипЗначения.СодержитТип(Тип("Число"));', 'ДаДаНет'],
      Схема: ['Сх = Новый СхемаЗапроса; Сх.УстановитьТекстЗапроса("ВЫБРАТЬ А.Б КАК Б ИЗ (ВЫБРАТЬ 1 КАК Б ОБЪЕДИНИТЬ ВСЕ ВЫБРАТЬ 2) КАК А"); О = Сх.ПакетЗапросов[0].Операторы[0]; Вл = О.Источники[0].Источник; Вл.Запрос.Операторы[0].ВыбираемыеПоля.Добавить("5"); Вл.Запрос.Колонки[1].Псевдоним = "Нов"; О.ВыбираемыеПоля.Добавить("А.Нов"); О.ВыбираемыеПоля.Добавить("&ЦФО");'
        + ' Возврат "" + Вл.Запрос.Операторы.Количество() + СтрСоединить(СтрРазделить(Сх.ПолучитьТекстЗапроса(), Символы.ПС + Символы.Таб, Ложь), " ");', '2ВЫБРАТЬ А.Б КАК Б, А.Нов КАК Нов, &ЦФО КАК ЦФО ИЗ (ВЫБРАТЬ 1 КАК Б, 5 КАК Нов ОБЪЕДИНИТЬ ВСЕ ВЫБРАТЬ 2, NULL) КАК А'],
      Идентификаторы: ['С = Новый Соответствие; К = Новый УникальныйИдентификатор; С.Вставить(К, 5); Возврат "" + (С[Новый УникальныйИдентификатор] = Неопределено) + С[Новый УникальныйИдентификатор(Строка(К))] + (Тип("Строка") = "Строка");', 'Да5Нет'],
      Момент: ['Д = Документы.Заказ.НайтиПоНомеру("7"); Г = Новый Граница(Д.МоментВремени(), ВидГраницы.Исключая); Возврат Формат(Г.Значение.Дата, "ДФ=yyyyMMddHHmmss") + (Г.Значение.Ссылка = Д);', '20261030120000Да'],
      Вложенная: ['З = Новый Запрос("ВЫБРАТЬ Т.Ссылка КАК С, Т.Товары.(Количество) КАК Т ИЗ Документ.Заказ КАК Т"); Т = З.Выполнить().Выгрузить(); В = З.Выполнить().Выбрать(); В.Следующий(); Возврат "" + ТипЗнч(Т[0].Т) + Т[0].Т.Итог("Количество") + ТипЗнч(В.Т);', 'Таблица значений8Результат запроса'],
      ПорядокОбъединения: ['З = Новый Запрос("ВЫБРАТЬ 2 КАК А ИЗ Справочник.Ключи КАК Т ГДЕ Т.Код = ""1"" ОБЪЕДИНИТЬ ВСЕ ВЫБРАТЬ 1 УПОРЯДОЧИТЬ ПО А"); Т = З.Выполнить().Выгрузить(); Возврат "" + Т[0].А + Т[1].А;', '12'],
      Заполнено: ['З = Новый Запрос("ВЫБРАТЬ 1 КАК А ГДЕ ЛОЖЬ"); Р = З.Выполнить(); Возврат "" + ЗначениеЗаполнено(Р) + ЗначениеЗаполнено(Р.Выбрать());', 'ДаДа'],
      НайтиМетаданные: ['Возврат "" + (Метаданные.НайтиПоПолномуИмени("Документ.Заказ.ТабличнаяЧасть.Товары") = Метаданные.Документы.Заказ.ТабличныеЧасти.Товары) + (Метаданные.НайтиПоПолномуИмени("Документ.Нет") = Неопределено);', 'ДаДа'],
      Константы: ['М = Константы.Хранилище.СоздатьМенеджерЗначения(); Возврат М.Настройки() + "|" + ТипЗнч(М.Значение) + "|" + Константы.Срок.Получить();', 'пусто|Не определено|0'],
      Среда: ['С = Новый СистемнаяИнформация; Возврат С.ВерсияПриложения + "|" + ТекущийЯзык().КодЯзыка + "|" + (ПолучитьСкоростьКлиентскогоСоединения() = СкоростьКлиентскогоСоединения.Низкая);', '8.3.24.0|ru|Нет'],
      // ВидДвижения in a grouping, a field the rows of the data do not have.
      Группы: ['З = Новый Запрос("ВЫБРАТЬ Т.ВидДвижения КАК Вид, СУММА(Т.Сумма) КАК С, МАКСИМУМ(Т.День) КАК Д ИЗ &Т КАК Т СГРУППИРОВАТЬ ПО Т.ВидДвижения"); Н = РегистрыНакопления.План.СоздатьНаборЗаписей(); С = Н.Добавить(); С.Сумма = 2; С = Н.Добавить(); С.Сумма = 3; З.УстановитьПараметр("Т", Н.Выгрузить()); Т = З.Выполнить().Выгрузить(); Возврат "" + Т.Количество() + Т[0].Вид + Т[0].С;', '1Приход5'],
      Поле: ['З = Новый Запрос("ВЫБРАТЬ Т.Сумма КАК С, Т.День КАК Д ИЗ РегистрНакопления.План КАК Т"); Т = З.Выполнить().Выгрузить(); Возврат "" + Т[0].С + (Т[0].Д = \'00010101\');', '4Да'],
      Метаданные: ['М = Метаданные.Документы.Заказ; Возврат "" + М.ТабличныеЧасти.Количество() + М.ТабличныеЧасти[0].Реквизиты.Количество + (М.Проведение = Метаданные.СвойстваОбъектов.Проведение.Разрешить) + М.СтандартныеРеквизиты.Дата.Имя + (Метаданные.Документы["Заказ"] = М);'.replace('Количество +', 'Количество.Имя +'), '1КоличествоДаДатаДа'],
      Запрос: ['З = Новый Запрос("ВЫБРАТЬ &А КАК А"); З.Параметры.Вставить("А", 7); П = З.Параметры; З.УстановитьПараметр("Б", 1); Возврат "" + П.Количество() + З.Выполнить().Выгрузить()[0].А;', '27'],
      Пробел: ['З = Новый Запрос("ВЫБРАТЬ" + Символы.НПП + "1 КАК А"); Возврат "" + З.Выполнить().Выгрузить()[0].А;', '1'],
      Колонка: ['Т = Новый ТаблицаЗначений; Т.Колонки.Добавить("А"); С = Т.Добавить(); С.А = 5; Т.Колонки.А.Имя = "Б"; Возврат "" + Т[0].Б + Т.Колонки[0].Имя;', '5Б'],
      Выборка: ['Т = Новый ТаблицаЗначений; Т.Колонки.Добавить("А", Новый ОписаниеТипов("Число")); Т.Колонки.Добавить("Б", Новый ОписаниеТипов("Число")); Для Н = 1 По 4 Цикл С = Т.Добавить(); С.А = Цел((Н + 1) / 2); С.Б = Н; КонецЦикла;'
        + ' З = Новый Запрос("ВЫБРАТЬ Т.А КАК А, Т.Б КАК Б ПОМЕСТИТЬ В1 ИЗ &Т КАК Т; ВЫБРАТЬ В1.А КАК А, В1.Б КАК Б ИЗ В1 УПОРЯДОЧИТЬ ПО Б"); З.УстановитьПараметр("Т", Т); В = З.Выполнить().Выбрать(); Р = ""; Пока В.СледующийПоЗначениюПоля("А") Цикл Р = Р + В.А + ":"; Пока В.Следующий() Цикл Р = Р + В.Б; КонецЦикла; КонецЦикла; Возврат Р;', '1:122:34'],
    };
    const file = path.join(dir, 'п.bsl'), mocks = path.join(dir, 'm.json');
    fs.writeFileSync(file, Object.entries(cases).map(([n, [body]]) => 'Функция ' + n + '_() Экспорт\n\t' + body + '\nКонецФункции').join('\n'));
    fs.writeFileSync(mocks, JSON.stringify({ emptyTables: true, tables: { 'РегистрНакопления.План': [{ Сумма: 4 }],
      'Справочник.Ключи': [{ Ссылка: 'Справочники.Ключи.а1', Код: { $qfcTyped: 'string', value: '1' }, Наименование: 'Ябвг один' }, { Ссылка: 'Справочники.Ключи.а2', Код: { $qfcTyped: 'string', value: '2' }, Наименование: 'ябвг' }],
      'Документ.Заказ': [{ Ссылка: 'Документы.Заказ.д1', Номер: { $qfcTyped: 'string', value: '7' }, Дата: '2026-10-30T12:00:00' }], 'Документ.Заказ.Товары': [{ Ссылка: 'Документы.Заказ.д1', НомерСтроки: 1, Количество: 3 }, { Ссылка: 'Документы.Заказ.д1', НомерСтроки: 2, Количество: 5 }] } }));
    return Promise.all(Object.entries(cases).map(async ([n, [, want]]) => { const r = await cli('run', file, n + '_', '--base', cf, '--mocks', mocks, '--json'), o = JSON.parse(r.out); return [n, o.value && o.value.text, want, r.out]; })).then((all) => {
      const wrong = [];
      for (const [n, got, want, out] of all) if (got !== want) wrong.push(n + ': ' + got + ' / ' + want + '\n' + out.replace(/\s+/g, ' ').slice(0, 900));
      assert.deepEqual(wrong, []);
    }).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
  } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
});

test('run: what the postings of fifteen documents of different accounting blocks asked (each answer checked in 1C 8.3.27)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-blocks-'));
  try {
    const cf = path.join(dir, 'cf'), put = (rel, text) => { const f = path.join(cf, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
    const NS = 'xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:cfg="http://v8.1c.ru/8.1/data/enterprise/current-config"';
    const field = (tag, name, t) => `<${tag} uuid="1"><Properties><Name>${name}</Name><Type><v8:Type>${t}</v8:Type></Type></Properties></${tag}>`;
    const obj = (kind, name, props, kids = '') => put(({ Catalog: 'Catalogs', Document: 'Documents', InformationRegister: 'InformationRegisters', FunctionalOption: 'FunctionalOptions', SessionParameter: 'SessionParameters', Constant: 'Constants' })[kind] + '/' + name + '.xml',
      `<MetaDataObject ${NS}><${kind} uuid="1"><Properties><Name>${name}</Name>${props}</Properties><ChildObjects>${kids}</ChildObjects></${kind}></MetaDataObject>`);
    put('Configuration.xml', `<MetaDataObject ${NS}><Configuration><Properties><Name>Т</Name><CompatibilityMode>Version8_3_24</CompatibilityMode></Properties><ChildObjects>`
      + '<SessionParameter>Склад</SessionParameter><FunctionalOption>Учет</FunctionalOption><Constant>Учет</Constant><Catalog>Ключи</Catalog><Document>Заказ</Document><InformationRegister>Цены</InformationRegister></ChildObjects></Configuration></MetaDataObject>');
    put('Ext/SessionModule.bsl', 'Процедура УстановкаПараметровСеанса(Имена)\n\tЕсли Имена <> Неопределено Тогда ПараметрыСеанса.Склад = "из модуля сеанса"; КонецЕсли;\nКонецПроцедуры');
    obj('SessionParameter', 'Склад', '<Type><v8:Type>xs:string</v8:Type></Type>');
    obj('Constant', 'Учет', '<Type><v8:Type>xs:boolean</v8:Type></Type>');
    obj('FunctionalOption', 'Учет', '<Location>Catalog.Ключи.Attribute.Флаг</Location>');
    obj('Catalog', 'Ключи', '<CodeLength>3</CodeLength><DescriptionLength>20</DescriptionLength>', field('Attribute', 'Флаг', 'xs:boolean') + field('Attribute', 'Ключ', 'v8:ValueStorage'));
    obj('Document', 'Заказ', '<NumberLength>5</NumberLength>', field('Attribute', 'Сумма', 'xs:decimal'));
    obj('InformationRegister', 'Цены', '<InformationRegisterPeriodicity>Day</InformationRegisterPeriodicity><WriteMode>Independent</WriteMode>', field('Dimension', 'Товар', 'cfg:CatalogRef.Ключи') + field('Resource', 'Цена', 'xs:decimal'));
    const names = (query) => ['З = Новый Запрос("' + query + '"); Рез = ""; Для Каждого К Из З.Выполнить().Колонки Цикл Рез = Рез + К.Имя + ","; КонецЦикла; Возврат Рез;'];
    const T0 = 'ВЫБРАТЬ 1 КАК А, 2 КАК Б, 3 КАК Г ПОМЕСТИТЬ Т0; ';
    const cases = {
      Имена1: [...names(T0 + 'ВЫБРАТЬ Т.А, 5 КАК Б, Т.*, 7 КАК А ИЗ Т0 КАК Т'), 'А1,Б,А2,Б1,Г,А,'],
      Имена2: [...names(T0 + 'ВЫБРАТЬ Т.А, Т.Б, Т.* ПОМЕСТИТЬ Т1 ИЗ Т0 КАК Т; ВЫБРАТЬ Т.А, Т.Б, Т.* ИЗ Т1 КАК Т'), 'А,Б,А2,Б2,А1,Б1,Г,'],
      Имена3: [...names(T0 + 'ВЫБРАТЬ Т.А, Т.*, 1 КАК А1 ИЗ Т0 КАК Т'), 'А,А2,Б,Г,А1,'],
      Имена4: [...names(T0 + 'ВЫБРАТЬ Т.А + 1, Т.*, Т.Б + 1 ИЗ Т0 КАК Т'), 'Поле1,А,Б,Г,Поле2,'],
      ВнеСтрок: ['З = Новый Запрос("ВЫБРАТЬ Т.Флаг ИЗ Справочник.Ключи КАК Т ГДЕ ЛОЖЬ"); Р = З.Выполнить(); В = Р.Выбрать(); В.Следующий(); С = Новый Структура("Флаг", 5); ЗаполнитьЗначенияСвойств(С, В); Возврат "" + ТипЗнч(В.Флаг) + "|" + ТипЗнч(С.Флаг) + "|" + ТипЗнч(Справочники.Ключи.ПустаяСсылка().Флаг);', 'Не определено|Не определено|Булево'],
      ТипыСхемы: ['Сх = Новый СхемаЗапроса; Сх.УстановитьТекстЗапроса("ВЫБРАТЬ А.Код КАК К ИЗ Справочник.Ключи КАК А ГДЕ А.Код = ""1"" УПОРЯДОЧИТЬ ПО К"); З = Сх.ПакетЗапросов[0]; О = З.Операторы[0];'
        + ' Возврат "" + Сх + "|" + О + "|" + ТипЗнч(О) + "|" + ТипЗнч(О.ВыбираемыеПоля) + "|" + О.Отбор + "|" + З.Порядок + "|" + О.ВыбираемыеПоля[0];',
      'СхемаЗапроса|ОператорВыбратьСхемыЗапроса|Оператор выбрать схемы запроса|Поля схемы запроса|ВыраженияСхемыЗапроса|ВыраженияПорядкаСхемыЗапроса|А.Код'],
      Опция: ['Возврат "" + ПолучитьФункциональнуюОпцию("Учет");', 'Нет'],
      Сеанс: ['Возврат ПараметрыСеанса.Склад;', 'из модуля сеанса'],
      ПустойЗапрос: ['З = Новый Запрос; Возврат "[" + З.Текст + "]" + ТипЗнч(З.Текст);', '[]Строка'],
      ИмяВременной: ['М = Новый МенеджерВременныхТаблиц; З = Новый Запрос("ВЫБРАТЬ 1 КАК А ПОМЕСТИТЬ СтрокиОтчета"); З.МенеджерВременныхТаблиц = М; З.Выполнить(); Возврат М.Таблицы[0].ПолноеИмя + (М.Таблицы.Найти("строкиотчета") <> Неопределено);', 'СтрокиОтчетаДа'],
      Изменен: ['О = Документы.Заказ.СоздатьДокумент(); Р = "" + О.Модифицированность(); С = Справочники.Ключи.НайтиПоКоду("1").ПолучитьОбъект(); Р = Р + С.Модифицированность(); С.ДополнительныеСвойства.Вставить("А", 1); Р = Р + С.Модифицированность(); С.Флаг = С.Флаг; Возврат Р + С.Модифицированность();', 'НетНетНетДа'],
      КлючЗаписи: ['К = РегистрыСведений.Цены.СоздатьКлючЗаписи(Новый Структура("Период, Товар", Дата(2026, 5, 6, 7, 8, 9), Справочники.Ключи.НайтиПоКоду("1"))); Возврат Формат(К.Период, "ДФ=yyyyMMddHHmmss") + К.Товар.Код + ТипЗнч(К);', '202605060000001Регистр сведений ключ записи: Цены'],
      Индексы: ['Т = Новый ТаблицаЗначений; Т.Колонки.Добавить("А"); Т.Колонки.Добавить("Б"); Т.Индексы.Добавить("А, Б"); Для Каждого И1 Из Т.Индексы Цикл Возврат "" + И1; КонецЦикла;', 'А, Б'],
      ТипИзХранилища: ['К = Справочники.Ключи.НайтиПоКоду("1").Ключ.Получить(); Возврат "" + (К = Тип("ДокументСсылка.Заказ")) + (Метаданные.НайтиПоТипу(К) = Метаданные.Документы.Заказ);', 'ДаДа'],
      СписокИзХранилища: ['К = Справочники.Ключи.НайтиПоКоду("2").Ключ.Получить(); Возврат "" + ТипЗнч(К) + К.Количество() + К[0].Значение + К[0].Представление + К[0].Пометка;', 'Список значений15пятьДа'],
    };
    const file = path.join(dir, 'п.bsl'), mocks = path.join(dir, 'm.json'), s = (value) => ({ $qfcTyped: 'string', value }), storage = (value) => ({ $qfcTyped: 'storage', value });
    fs.writeFileSync(file, Object.entries(cases).map(([n, [body]]) => 'Функция ' + n + '_() Экспорт\n\t' + body + '\nКонецФункции').join('\n'));
    fs.writeFileSync(mocks, JSON.stringify({ emptyTables: true, tables: { 'Справочник.Ключи': [
      { Ссылка: 'Справочники.Ключи.а1', Код: s('1'), Наименование: 'один', Флаг: false, Ключ: storage({ $qfcTyped: 'type', value: 'DocumentRef.Заказ' }) },
      { Ссылка: 'Справочники.Ключи.а2', Код: s('2'), Наименование: 'два', Флаг: true, Ключ: storage({ $qfcTyped: 'list', value: [[5, 'пять', true]] }) }] } }));
    const all = await Promise.all(Object.entries(cases).map(async ([n, [, want]]) => { const r = await cli('run', file, n + '_', '--base', cf, '--mocks', mocks, '--json'), o = JSON.parse(r.out); return [n, o.value && o.value.text, want, r.out]; }));
    assert.deepEqual(all.filter(([, got, want]) => got !== want).map(([n, got, want, out]) => n + ': ' + got + ' / ' + want + '\n' + out.replace(/\s+/g, ' ').slice(0, 700)), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('run: conditions over tabular sections find the rows 1C finds', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-sections-'));
  try {
    const put = (rel, text) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
    const section = (name) => `<TabularSection uuid="2"><Properties><Name>${name}</Name></Properties><ChildObjects/></TabularSection>`;
    put('Configuration.xml', '<MetaDataObject><Configuration><Properties><Name>Т</Name></Properties><ChildObjects><Catalog>Акции</Catalog></ChildObjects></Configuration></MetaDataObject>');
    put('Catalogs/Акции.xml', `<MetaDataObject><Catalog uuid="1"><Properties><Name>Акции</Name><CodeLength>3</CodeLength><DescriptionLength>9</DescriptionLength></Properties><ChildObjects>${section('Условия')}${section('Подарки')}</ChildObjects></Catalog></MetaDataObject>`);
    const tables = { 'Справочник.Акции': [], 'Справочник.Акции.Условия': [], 'Справочник.Акции.Подарки': [] };
    for (let i = 0; i < 35; i++) {
      const Ссылка = 'Справочники.Акции.А' + i, rows = (name, n) => { for (let k = 1; k <= n; k++) tables['Справочник.Акции.' + name].push({ Ссылка, НомерСтроки: k }); };
      tables['Справочник.Акции'].push({ Ссылка, Код: i === 34 ? '' : 'К' + i, ПометкаУдаления: false });
      rows('Условия', i < 24 ? 1 : i < 27 ? 2 : 0); rows('Подарки', i < 2 ? 1 : i === 2 ? 2 : 0);
    }
    const words = { a: 'П.Условия.НомерСтроки = 1', b: 'П.Условия.НомерСтроки = 2', x: 'П.Подарки.НомерСтроки = 1', y: 'П.Подарки.НомерСтроки = 2', y1: 'П.Подарки.НомерСтроки', c: 'НЕ П.ПометкаУдаления', d: 'П.Код = """"',
      f: 'П.Условия.НомерСтроки', g: 'ВЫБОР КОГДА П.ПометкаУдаления ТОГДА 5 ИНАЧЕ П.Условия.НомерСтроки КОНЕЦ' };
    const { cases } = JSON.parse(fs.readFileSync(new URL('../bsl-form-analysis/bsl-query-sections.1c.json', import.meta.url), 'utf8'));
    const text = (said) => said.replace('П.НаборПодарков.НомерСтроки', 'y1').split(/(?<=[( ])|(?=[) ])/).map((w) => words[w] || w).join('');
    const code = (where) => `Функция Т() Экспорт
      З = Новый Запрос("ВЫБРАТЬ П.Условия.(НомерСтроки) КАК Ч, П.Подарки.(НомерСтроки) КАК Н ИЗ Справочник.Акции КАК П ГДЕ ${where}"); З.УстановитьПараметр("П", Истина); З.УстановитьПараметр("Ч", 1);
      Р = ""; Для Каждого С Из З.Выполнить().Выгрузить() Цикл Р = Р + "[" + СтрСоединить(С.Ч.ВыгрузитьКолонку(0), "+") + "/" + СтрСоединить(С.Н.ВыгрузитьКолонку(0), "+") + "];"; КонецЦикла; Возврат Р;
    КонецФункции`;
    const differ = [];
    for (const [said, want] of Object.entries(cases)) {
      const r = run(openCode(code(text(said)), { base: dir }), { method: 'Т', mocks: { tables } }), rows = r.status === 'done' ? JSON.parse(JSON.stringify(r.value.display)).replace(/^"|"$/g, '').split(';').filter(Boolean) : [r.status + ' ' + r.error];
      const groups = new Map(); for (const x of rows) groups.set(x, (groups.get(x) || 0) + 1);
      const got = want.includes(':') ? [rows.length + ':', ...[...groups].map(([k, n]) => k + 'x' + n)].sort().join(' ') : String(rows.length);
      // «x И НЕ y» reads Подарки alone: 1C leaves out the rows of Условия too, they are shown here.
      if (got !== want && said !== 'x И НЕ y') differ.push(said + ': ' + got + ' / 1C ' + want);
    }
    assert.deepEqual(differ, []);
    assert.ok(Object.keys(cases).length > 150);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the records of a set have a number when written, its table has the numbers of the rows; messages and empty references', () => {
  const t = (code, job = {}) => { const r = run(openCode('Функция Т() Экспорт\n' + code + '\nКонецФункции', job.base ? { base: job.base } : {}), { method: 'Т', mocks: job.mocks }); return r.error || (r.value && r.value.display); };
  assert.equal(t('ПолучитьСообщенияПользователю(Истина); С = Новый СообщениеПользователю; С.Текст = "один"; С.Поле = "Поле1"; С.Сообщить(); Сообщить("два");\nР = ""; Для Каждого С Из ПолучитьСообщенияПользователю() Цикл Р = Р + "|" + С.Текст + "/" + С.Поле; КонецЦикла; ПолучитьСообщенияПользователю(Истина); Возврат Р + ПолучитьСообщенияПользователю().Количество();'), '|один/Поле1|два/0');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-set-')), NS = 'xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:cfg="http://v8.1c.ru/8.1/data/enterprise/current-config"';
  try {
    const put = (rel, text) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
    const field = (tag, name, types) => `<${tag} uuid="3"><Properties><Name>${name}</Name><Type>${types.map((x) => `<v8:Type>${x}</v8:Type>`).join('')}</Type></Properties></${tag}>`;
    put('Configuration.xml', '<MetaDataObject><Configuration><Properties><Name>Т</Name></Properties><ChildObjects><Catalog>Товары</Catalog><Document>Заказ</Document><AccumulationRegister>План</AccumulationRegister></ChildObjects></Configuration></MetaDataObject>');
    put('Catalogs/Товары.xml', '<MetaDataObject><Catalog uuid="1"><Properties><Name>Товары</Name></Properties><ChildObjects/></Catalog></MetaDataObject>');
    put('Documents/Заказ.xml', `<MetaDataObject ${NS}><Document uuid="1"><Properties><Name>Заказ</Name></Properties><ChildObjects><TabularSection uuid="2"><Properties><Name>Товары</Name></Properties><ChildObjects>${field('Attribute', 'Товар', ['cfg:CatalogRef.Товары'])}${field('Attribute', 'Любой', ['cfg:CatalogRef.Товары', 'cfg:DocumentRef.Заказ'])}</ChildObjects></TabularSection></ChildObjects></Document></MetaDataObject>`);
    put('AccumulationRegisters/План.xml', `<MetaDataObject ${NS}><AccumulationRegister uuid="1"><Properties><Name>План</Name></Properties><ChildObjects>${field('Resource', 'Сумма', ['xs:decimal'])}</ChildObjects></AccumulationRegister></MetaDataObject>`);
    const own = { base: dir, mocks: { tables: { 'Справочник.Товары': [] } } };
    assert.equal(t('Н = РегистрыНакопления.План.СоздатьНаборЗаписей(); А = Н.Добавить(); Б = Н.Добавить(); В = Н.Вставить(0); Т = Н.Выгрузить(); Р = "" + А.НомерСтроки + В.НомерСтроки + " " + Т[0].НомерСтроки + Т[2].НомерСтроки; Н.Загрузить(Т); Возврат Р + " " + Н[2].НомерСтроки;', own), '00 13 0');
    assert.match(t('Н = РегистрыНакопления.План.СоздатьНаборЗаписей(); С = Н.Добавить(); С.НомерСтроки = 5;', own), /Поле объекта недоступно для записи \(НомерСтроки\)/);
    assert.equal(t('Д = Документы.Заказ.СоздатьДокумент(); С = Д.Товары.Добавить(); Возврат "" + ТипЗнч(С.Товар) + "|" + ТипЗнч(С.Любой) + "|" + ТипЗнч(Д.Товары.Вставить(0).Товар) + "|" + С.НомерСтроки;', own), 'Товары|Не определено|Товары|2');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('several mocks: each over those before it, in the command and in the API', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-layers-'));
  try {
    const put = (name, o) => { const f = path.join(dir, name); fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o)); return f; };
    const system = { tables: { 'Справочник.Цены': [{ Ссылка: 'Справочники.Цены.А', Цена: 5 }, { Ссылка: 'Справочники.Цены.Б', Цена: 7 }] } };
    const own = { tables: { 'Справочник.Цены': [{ Ссылка: 'Справочники.Цены.А', Цена: 6 }] } };
    const code = 'Функция Т() Экспорт\nЗ = Новый Запрос("ВЫБРАТЬ СУММА(Т.Цена) КАК С ИЗ Справочник.Цены КАК Т");\nВозврат З.Выполнить().Выгрузить()[0].С;\nКонецФункции';
    assert.equal(run(openCode(code), { method: 'Т', mocks: [system, own] }).value.display, '13');
    const file = put('Модуль.bsl', code);
    const r = await cli('run', file, 'Т', '--mocks', put('system.json', system), '--mocks', put('own.json', own));
    assert.match(r.out, /13/);
    assert.equal((await cli('run', file, 'Т', '--mocks', put('bad.json', '[]'))).code, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the folder mocks of a base: a mock by its name, the list of them, what a run lacked', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bslrun-folder-'));
  try {
    const put = (rel, text) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
    const file = put('src/Модуль.bsl', 'Функция Т() Экспорт\nЗ = Новый Запрос("ВЫБРАТЬ Т.Ссылка.Владелец КАК С ИЗ Справочник.Цены КАК Т");\nВозврат З.Выполнить().Выгрузить().Количество();\nКонецФункции');
    put('mocks/система.json', '{ "tables": { "Справочник.Склады": [] } }');
    put('mocks/цены.json', '{ "tables": { "Справочник.Цены": [{ "Ссылка": "Справочники.Цены.А" }] } }');
    const asked = path.join(dir, 'вопросы.txt');
    await cli('run', file, 'Т', '--mocks', 'система', '--mocks', 'цены', '--questions', asked);
    const lacked = () => JSON.parse(fs.readFileSync(asked, 'utf8'));
    assert.deepEqual(lacked().questions, ['Поле запроса: Справочники.Цены.А.Владелец']);
    assert.deepEqual(lacked().mocks, ['система', 'цены']);
    assert.ok(lacked().needs.some((n) => n.kind === 'object' && n.ref === 'Справочники.Цены.А'));
    // The answers of the base to these needs, as СборМока writes them, and the run over them: nothing is left.
    const owner = 'Справочники.Склады.00000000-0000-0000-0000-00000000000a';
    const answer = { tables: { 'Справочник.Цены': [{ Ссылка: 'Справочники.Цены.А', Владелец: owner }] }, keys: { 'Справочник.Цены': ['Ссылка'] }, read: lacked().needs.map(() => ({ rows: 1 })) };
    put('mocks/добор.json', JSON.stringify({ filled: [{ needs: lacked().needs, answer }] }));
    const full = await cli('run', file, 'Т', '--mocks', 'система', '--mocks', 'цены', '--mocks', 'добор', '--questions', asked);
    assert.equal(full.code, 0, full.out + full.err);
    assert.deepEqual(lacked().needs, []);
    put('mocks/добор.json', JSON.stringify({ filled: [{ needs: [{ kind: 'rows', table: 'Справочник.Цены', conds: [] }], answer: { ...answer, read: [{ rows: 1, truncated: true }] } }] }));
    assert.match((await cli('run', file, 'Т', '--mocks', 'добор')).out, /прочитаны не все строки.*цены/i);
    put('mocks/добор.json', '{ "filled": [{}] }');
    assert.equal((await cli('run', file, 'Т', '--mocks', 'добор')).code, 2);
    fs.unlinkSync(path.join(dir, 'mocks/добор.json'));
    await cli('run', file, 'Т', '--mocks', 'система.json', '--questions', asked);
    assert.ok(lacked().questions.includes('Таблица запроса: Справочник.Цены'));
    const none = await cli('run', file, 'Т', '--mocks', 'заказ');
    assert.equal(none.code, 2);
    assert.match(none.err, /нет файла заказ; в папке mocks есть: система, цены/);
    const list = await cli('mocks', path.join(dir, 'src'));
    assert.equal(list.code, 0);
    assert.match(list.out, /система  1 КБ[^]*цены  1 КБ/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
