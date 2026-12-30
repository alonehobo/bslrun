// XML, DOM, XDTO, files, streams, ZIP, HTTP, hashes, internal strings, spreadsheet documents,
// totals of queries and Выполнить as 1C 8.3.27 computes them (bsl-host.1c.json, recorded
// 2026-12-30), and what a run says of values outside the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { mountLoose, wrapFragment, LOOSE_REL } from './external-module.mjs';
import { ConfigIndex } from './config-index.mjs';
import { runMethod } from './code-run.mjs';
import { HASHES } from './bsl-hash.mjs';
import { inflateRaw } from './bsl-files.mjs';

const nothing = { extensions: [], read: () => null, commonModules: () => [], exists: () => false, list: () => [] };
function runBody(body, mocks, more = {}) {
  const { text, shift } = wrapFragment('Функция Т(Парам = Неопределено) Экспорт\nРезультат = "";\n' + body + '\nВозврат Результат;\nКонецФункции');
  const loose = mountLoose(nothing, { context: 'server' });
  const index = new ConfigIndex(Object.assign(Object.create(loose), { read: (owner, rel) => (owner === '' && rel === LOOSE_REL ? text : loose.read(owner, rel)) }));
  return runMethod(index, { rel: LOOSE_REL, shift, method: 'Т', mocks, ...more });
}
const plainText = (s) => String(s).split(String.fromCharCode(160)).join(' ').replace(/[A-Z]:\\[^'|;]*?v8_[0-9A-F]+_\d+/g, 'TMP').replace(/v8_[0-9A-F]+_[0-9a-f]+/g, 'TMP');

// bsl-host.1c85.json: members and query words new in 8.5, recorded in 8.5.4.2072 (the cases of 8.3.27 give the same there).
for (const [file, version] of [['./bsl-host.1c.json', '8.3.27'], ['./bsl-host.1c85.json', '8.5.4']]) test('objects with a state give what 1C ' + version + ' gives', () => {
  const recorded = JSON.parse(fs.readFileSync(new URL(file, import.meta.url), 'utf8'));
  const wrong = [];
  for (const [name, { code, want, mocks }] of Object.entries(recorded)) {
    const r = runBody('Попытка\n' + code + '\nИсключение\nРезультат = "ОШИБКА: " + КраткоеПредставлениеОшибки(ИнформацияОбОшибке());\nКонецПопытки;\n'
      + 'Результат = СтрЗаменить(СтрЗаменить(Строка(Результат), Символы.ПС, "¶"), Символы.ВК, "§");', mocks);
    const got = r.status === 'done' ? plainText(r.value.text) : r.status + ' ' + (r.error || r.questions.map((q) => q.question).join('; '));
    if (got !== want) wrong.push(name + '\n  1C:  ' + want + '\n  run: ' + got);
  }
  assert.deepEqual(wrong, []);
});

test('hashes and inflate against node', () => {
  for (const kind of Object.keys(HASHES)) for (const n of [0, 55, 56, 64, 111, 112, 128, 1000]) {
    const b = randomBytes(n);
    assert.equal(Buffer.from(HASHES[kind](b)).toString('hex'), createHash(kind).update(b).digest('hex'), kind + ' of ' + n);
  }
  for (const text of ['', 'а', 'привет '.repeat(500), randomBytes(4000).toString('hex')]) for (const strategy of [0, 2, 4]) {
    const b = Buffer.from(text);
    assert.equal(Buffer.from(inflateRaw(deflateRawSync(b, { strategy }), b.length)).toString(), text);
  }
});

test('the clock: computed, fixed by mocks.now with its zone', () => {
  const live = runBody('Результат = ТекущаяДата();');
  assert.equal(live.status, 'done');
  assert.equal(live.value.kind, 'date');
  const now = '2026-01-31T10:00:00+03:00';
  const text = 'Результат = Формат(ТекущаяДатаСеанса(), "ДФ=yyyyMMddHHmmss") + "|" + Формат(ТекущаяУниверсальнаяДата(), "ДФ=yyyyMMddHHmmss") + "|" + Формат(ТекущаяУниверсальнаяДатаВМиллисекундах(), "ЧГ=0");';
  assert.equal(runBody(text, { now }).value.text, '20260131100000|20260131070000|' + (Date.UTC(2026, 0, 31, 7) + 62135596800000));
  assert.throws(() => runBody(text, { now: 'завтра' }), /now/);
  // The data set's date wins, as before.
  assert.equal(runBody('Результат = Год(ТекущаяДата());', { data: { 'ТекущаяДата': '01.02.2020' } }).value.display.replace(/\s/g, ''), '2020');
});

test('what is outside the code is asked, not called done', () => {
  const asked = (body, question, answer_in, answer, want) => {
    const r = runBody(body);
    assert.equal(r.status, 'needs-answers', body);
    assert.ok(r.questions.some((q) => q.question === question && q.answer_in === answer_in), body + ': ' + JSON.stringify(r.questions));
    const again = runBody(body, answer);
    assert.equal(again.status, 'done', body + ': ' + JSON.stringify(again.questions));
    assert.equal(again.value.display, want);
  };
  asked('Результат = ИмяПользователя();', 'ИмяПользователя', 'mocks.data', { data: { 'ИмяПользователя': 'Иванов' } }, 'Иванов');
  asked('З = Новый Запрос; Результат = З.Чепуха;', 'З.Чепуха', 'mocks.values', { values: { 'З.Чепуха': 5 } }, '5');
  asked('Результат = Новый COMОбъект("X");', 'Новый COMОбъект("X")', 'mocks.values', { values: { 'Новый COMОбъект("X")': 1 } }, '1');
  asked('Ч = Новый ЧтениеТекста("C:\\а.txt", "UTF-8"); Результат = Ч.Прочитать();', 'Файл: C:\\а.txt', 'mocks.files', { files: { 'c:/а.txt': 'привет' } }, 'привет');
  asked('С = Новый HTTPСоединение("srv", 443, , , , , Новый ЗащищенноеСоединениеOpenSSL); О = С.Получить(Новый HTTPЗапрос("/a?b=1")); Результат = "" + О.КодСостояния + О.ПолучитьТелоКакСтроку();',
    'Ответ HTTP: GET https://srv/a?b=1', 'mocks.http', { http: { 'GET https://srv/a?b=1': { status: 201, body: { x: 1 } } } }, '201{\n "x": 1\n}');
});

test('HTTP: the request is an action, headers and the body of the response are read', () => {
  const r = runBody('С = Новый HTTPСоединение("srv"); З = Новый HTTPЗапрос("api"); З.УстановитьТелоИзСтроки("тело"); О = С.ОтправитьДляОбработки(З); Результат = О.Заголовки.Получить("X") + О.Заголовки["Y"];',
    { http: { '*srv/*': { headers: { X: '1', Y: '2' } } } });
  assert.equal(r.value.text, '12');
  assert.ok(r.effects.some((x) => x.kind === 'http' && x.text === 'POST http://srv/api\nтело'));
});

test('files: written ones are seen, a branch not decided leaves them unknown', () => {
  const r = runBody('Т = Новый ТекстовыйДокумент; Т.УстановитьТекст("а"); Т.Записать("C:\\o\\1.txt"); Если Парам = 1 Тогда Т.УстановитьТекст("б"); Т.Записать("C:\\o\\1.txt"); КонецЕсли; Ч = Новый ЧтениеТекста("C:\\o\\1.txt"); Результат = Ч.Прочитать();',
    { files: {} });
  assert.equal(r.status, 'needs-answers');
  const set = runBody('Ф = НайтиФайлы("C:\\in", "*.xml", Истина); Для Каждого Х Из Ф Цикл Результат = Результат + Х.Имя + ";"; КонецЦикла;', { files: { 'C:\\in\\b.xml': '<a/>', 'C:\\in\\s\\a.xml': '', 'C:\\in\\c.txt': '' } });
  assert.equal(set.value.text, 'b.xml;a.xml;');
});

test('an XML reader read on in a branch not decided is unknown after it', () => {
  const r = runBody('Ч = Новый ЧтениеXML; Ч.УстановитьСтроку("<a><b/></a>"); Ч.Прочитать(); Если Парам = 1 Тогда Ч.Прочитать(); КонецЕсли; Результат = Ч.Имя;');
  assert.equal(r.status, 'needs-answers');
});

test('Выполнить: an unknown name in the text is asked, a wrong text fails', () => {
  const r = runBody('А = 1; Выполнить("Если Парам = 5 Тогда А = 2; КонецЕсли;"); Результат = А;');
  assert.equal(r.status, 'needs-answers');
  assert.equal(runBody('А = 1; Выполнить("Если Парам = 5 Тогда А = 2; КонецЕсли;"); Результат = А;', undefined, { args: { 'Парам': 5 } }).value.display, '2');
  assert.match(runBody('Выполнить("А = = 1;");').error, /Ожидается выражение/);
});

test('what a call not followed may have done is not an error', () => {
  // A temporary file nothing seen wrote to; a stream over bytes not known; the parameter of details.
  assert.equal(runBody('И1 = ПолучитьИмяВременногоФайла("x"); Б = Новый ДвоичныеДанные(И1); Результат = Б.Размер();').status, 'needs-answers');
  assert.equal(runBody('Ч = Новый ЧтениеXML; Ч.ОткрытьПоток(Новый ПотокВПамяти(ПолучитьБуферДвоичныхДанныхИзДвоичныхДанных(Парам))); Ч.ПерейтиКСодержимому(); Результат = Ч.КодировкаXML;').status, 'needs-answers');
});

test('an archive not known leaves the folder it is put into unknown', () => {
  const r = runBody('К = ПолучитьИмяВременногоФайла(); СоздатьКаталог(К); А = Новый ЧтениеZipФайла(Парам); А.ИзвлечьВсе(К); Б = Новый ДвоичныеДанные(К + "\\1.xml"); Результат = Б.Размер();');
  assert.equal(r.status, 'needs-answers');
});

test('a spreadsheet document shows its rows', () => {
  const r = runBody('Результат = Новый ТабличныйДокумент; Результат.Область("R1C1").Текст = "a"; Результат.Область("R1C2").Текст = "b"; Результат.Область("R2C1").Текст = "c";');
  assert.equal(r.status, 'done');
  assert.equal(r.value.display, 'a\tb\nc');
});

test('an error of a query names its cause', () => {
  const r = runBody('Попытка К = Новый Запрос("ВЫБРАТЬ ВТ.А ИЗ ВТ КАК ВТ"); К.Выполнить(); Исключение Инф = ИнформацияОбОшибке(); Результат = Инф.Описание + "|" + Инф.Причина.Описание; КонецПопытки;');
  assert.equal(r.value.text, 'Ошибка при вызове метода контекста (Выполнить)|{(1, 17)}: Таблица не найдена "ВТ"\nВЫБРАТЬ ВТ.А ИЗ <<?>>ВТ КАК ВТ');
});

test('a temporary table of a manager given from outside is no error', () => {
  const r = runBody('К = Новый Запрос("ВЫБРАТЬ ВТ.А ИЗ ВТ КАК ВТ"); К.МенеджерВременныхТаблиц = Парам; Результат = К.Выполнить().Пустой();', undefined);
  assert.notEqual(r.status, 'raised');
});

test('the count of the used items of a filter follows its groups', () => {
  const r = runBody('О = Новый ОтборКомпоновкиДанных; Г = О.Элементы.Добавить(Тип("ГруппаЭлементовОтбораКомпоновкиДанных")); Г.Элементы.Добавить(Тип("ЭлементОтбораКомпоновкиДанных")); О.Элементы.Добавить(Тип("ЭлементОтбораКомпоновкиДанных")); Результат = "" + О.ПолучитьКоличествоИспользуемых(); Г.Использование = Ложь; Результат = Результат + О.ПолучитьКоличествоИспользуемых();');
  assert.equal(r.value && r.value.text, '21');
});
