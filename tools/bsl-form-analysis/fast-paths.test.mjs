// The fast ways of numbers and collections give what the full ones give:
// decimals in doubles while their digits fit, and reads of a structure or a map
// that look over its entries only while one of their keys is not known.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfigIndex } from './config-index.mjs';
import { evaluateAt } from './query-from-code.mjs';
import { FormAnalyzer } from './form-interpreter.mjs';
import { decOp, decCompare, decNum, decText } from './bsl-builtins.mjs';

// The exact decimal of a number value: its digits, else the text of its double.
function exact(x) {
  if (x.d !== undefined) return [x.d, x.s];
  let t = String(x.v);
  if (/e/i.test(t)) {
    if (Math.abs(x.v) >= 1e21) return [BigInt(Math.round(x.v)), 0];
    t = x.v.toFixed(30);
  }
  const neg = t.startsWith('-');
  const [whole, frac = ''] = t.replace(/^-/, '').split('.');
  const f = frac.replace(/0+$/, '');
  const d = BigInt(whole + f);
  return [neg ? -d : d, f.length];
}
function trimmed(d, s) {
  while (s > 0 && d % 10n === 0n) { d /= 10n; s--; }
  return [d, s];
}
// + - * % in BigInt, v parsed from the text: the result before the fast ways.
function reference(op, a, b) {
  const [x, xs] = exact(a), [y, ys] = exact(b);
  let d, s;
  if (op === '*') { d = x * y; s = xs + ys; }
  else {
    s = Math.max(xs, ys);
    const X = x * 10n ** BigInt(s - xs), Y = y * 10n ** BigInt(s - ys);
    if (op === '%' && Y === 0n) return null;
    d = op === '+' ? X + Y : op === '-' ? X - Y : X % Y;
  }
  [d, s] = trimmed(d, s);
  return { v: Number(decText(d, s, '.', '')), d, s };
}

// A seeded sequence: the same operands each run.
let seed = 20261009;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const int = (n) => Math.floor(rnd() * n);
const digits = (n) => { let t = String(1 + int(9)); for (let i = 1; i < n; i++) t += int(10); return BigInt(t); };
const SAFE = 2n ** 53n;
function operand() {
  const sign = rnd() < 0.3 ? -1n : 1n;
  switch (int(6)) {
    case 0: return decNum(sign * digits(1 + int(15)), int(7));          // money, quantities
    case 1: return decNum(sign * digits(16 + int(20)), int(31));        // a quotient's digits
    case 2: return decNum(sign * (SAFE - BigInt(int(20))), int(4));     // around 2^53
    case 3: return { k: 'num', v: Number(`${sign < 0 ? '-' : ''}${int(100000)}.${String(int(1000)).padStart(int(4) + 1, '0')}`) };
    case 4: return { k: 'num', v: [0, -0, 1, -1, 9007199254740991, -9007199254740991, 0.1, 1e-7, 123456789.123][int(9)] };
    default: return { k: 'num', v: Number(sign) * int(1000000) };
  }
}

test('decimals: + - * % and comparison in doubles give the BigInt result', () => {
  const wrong = [];
  for (let i = 0; i < 20000 && wrong.length < 5; i++) {
    const a = operand(), b = operand();
    for (const op of ['+', '-', '*', '%']) {
      const got = decOp(op, a, b), want = reference(op, a, b);
      if (want === null ? got !== null
        : !got || !Object.is(got.v, want.v) || String(exact(got)) !== String([want.d, want.s])
          || (got.d !== undefined && (got.d !== want.d || got.s !== want.s))) wrong.push(`${JSON.stringify(exact(a).map(String))} ${op} ${JSON.stringify(exact(b).map(String))}`);
    }
    const [x, xs] = exact(a), [y, ys] = exact(b);
    const s = Math.max(xs, ys), X = x * 10n ** BigInt(s - xs), Y = y * 10n ** BigInt(s - ys);
    if (decCompare(a, b) !== (X < Y ? -1 : X > Y ? 1 : 0)) wrong.push(`compare ${exact(a)} ${exact(b)}`);
    // A quotient keeps its digits; its double is the nearest one to them.
    const q = decOp('/', a, b);
    if (q && q.d !== undefined && !Object.is(q.v, Number(decText(q.d, q.s, '.', '')))) wrong.push(`/ ${exact(a)} ${exact(b)}`);
  }
  assert.deepEqual(wrong, []);
});

// A quotient by the words of nine digits of the texts (1C): its lowest word two
// below the divisor's highest one, rounded half away from zero.
function quotient(a, b) {
  const [x, xs] = exact(a), [y, ys] = exact(b);
  if (y === 0n) return null;
  const words = (d, s) => {
    const lo = -Math.ceil(s / 9), hiDigit = (d < 0n ? -d : d).toString().length - s - 1;
    return [lo, (hiDigit >= 0 ? Math.floor(hiDigit / 9) : -Math.ceil(-hiDigit / 9)) - lo + 1];
  };
  const [loA] = words(x, xs), [loB, lenB] = words(y, ys);
  const s = -9 * (loA - loB - lenB - 2), e = s - xs + ys;
  const n = e >= 0 ? x * 10n ** BigInt(e) : x, m = e >= 0 ? y : y * 10n ** BigInt(-e);
  const an = n < 0n ? -n : n, am = m < 0n ? -m : m;
  let q = (an * 2n + am) / (am * 2n);
  if ((n < 0n) !== (m < 0n)) q = -q;
  return trimmed(s >= 0 ? q : q * 10n ** BigInt(-s), Math.max(s, 0));
}

test('decimals: a quotient keeps the words of digits 1C gives; lazy results have the same digits', () => {
  const wrong = [];
  for (let i = 0; i < 20000 && wrong.length < 5; i++) {
    const a = operand(), b = rnd() < 0.05 ? { k: 'num', v: 0 } : operand();
    const want = quotient(a, b);
    for (const lazy of [false, true]) {
      const got = decOp('/', a, b, lazy);
      if (want === null ? got !== null : !got || String(exact(got)) !== String(want)) wrong.push(`${exact(a)} / ${exact(b)} lazy=${lazy}`);
    }
    for (const op of ['+', '-', '*', '%']) {
      const eager = decOp(op, a, b), lazy = decOp(op, a, b, true);
      if (eager === null ? lazy !== null : String(exact(eager)) !== String(exact(lazy))) wrong.push(`${exact(a)} ${op} ${exact(b)} lazy`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('decimals: the double of any digits is the parse of their text', () => {
  for (let i = 0; i < 5000; i++) {
    const d = (rnd() < 0.5 ? -1n : 1n) * digits(1 + int(40)), s = int(45);
    const r = decNum(d, s), [td, ts] = trimmed(d, s);
    assert.deepEqual([r.d, r.s], [td, ts]);
    assert.ok(Object.is(r.v, Number(decText(td, ts, '.', ''))), `${d}e-${s}`);
  }
});

// The function's result, its kind and text; Поля is a module the analysis has no text of.
function result(body) {
  const files = {
    'Configuration.xml': '<Configuration><ChildObjects><CommonModule>Тест</CommonModule><CommonModule>Поля</CommonModule></ChildObjects></Configuration>',
    'CommonModules/Тест/Ext/Module.bsl': 'Функция Т() Экспорт\n' + body + '\nКонецФункции',
  };
  const index = new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : files[rel] ?? null), commonModules: () => ['Тест', 'Поля'] });
  const r = evaluateAt(index, { rel: 'CommonModules/Тест/Ext/Module.bsl', line: 1 });
  return r.kind + ' ' + r.display;
}

test('collections: an entry by a key the analysis does not know keeps reads unknown, and only while it is there', () => {
  const map = 'С = Новый Соответствие; С.Вставить("а", 1); ';
  assert.equal(result(map + 'Возврат С["а"];'), 'num 1');
  assert.equal(result(map + 'Возврат С["б"];'), result('Возврат Неопределено;'));
  assert.match(result(map + 'С.Вставить(Поля.Ключ(), 2); Возврат С["а"];'), /^unknown /);
  assert.match(result(map + 'С.Вставить(Поля.Ключ(), 2); Возврат С["б"];'), /^unknown /);
  // The same entry, the same value: the read is that value.
  assert.equal(result(map + 'С.Вставить(Поля.Ключ(), 1); Возврат С["а"];'), 'num 1');
  // Removed, it no longer makes the reads unknown; a copy keeps it.
  assert.equal(result(map + 'С.Вставить(Поля.Ключ(), 2); С.Удалить(Поля.Ключ()); Возврат С["а"];'), 'num 1');
  assert.equal(result(map + 'С.Вставить(Поля.Ключ(), 2); С.Удалить(Поля.Ключ()); Возврат С["б"];'), result('Возврат Неопределено;'));
  assert.match(result(map + 'С.Вставить(Поля.Ключ(), 2); К = Новый Соответствие(С); Возврат К["а"];'), /^unknown /);
  assert.match(result(map + 'С.Вставить(Поля.Ключ(), 2); С.Очистить(); С.Вставить("а", 1); Возврат С["а"];'), /^num 1/);
  // A structure: a field beside one of an unknown name.
  assert.equal(result('С = Новый Структура("А", 1); Возврат С.А;'), 'num 1');
  assert.match(result('С = Новый Структура("А", 1); С.Вставить(Поля.Ключ(), 2); Возврат С.А;'), /^unknown /);
  assert.match(result('С = Новый Структура("А", 1); С.Вставить(Поля.Ключ(), 2); К = Новый Структура(Новый ФиксированнаяСтруктура(С)); Возврат К.А;'), /^unknown /);
});

// The answer of the compiled path (with its engine) and of the interpreter for one function.
function both(body) {
  const files = {
    'Configuration.xml': '<Configuration><ChildObjects><CommonModule>Тест</CommonModule></ChildObjects></Configuration>',
    'CommonModules/Тест/Ext/Module.bsl': 'Функция Т() Экспорт\n' + body + '\nКонецФункции',
  };
  const index = new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : files[rel] ?? null), commonModules: () => ['Тест'] });
  const job = { rel: 'CommonModules/Тест/Ext/Module.bsl', line: 1 };
  const { execution, ...fast } = evaluateAt(index, { ...job, executionInfo: true });
  const slow = evaluateAt(index, { ...job, engine: 'interpreter' });
  assert.deepEqual(fast, slow, body);
  return { engine: execution.engine, text: fast.error ? 'error ' + fast.error : fast.kind + ' ' + fast.display };
}

test('structures and value tables: fields written and read directly give the interpreter\'s answer', () => {
  const cases = [
    // Fields of a structure: read, written, the spelling of the last write kept as the key's name.
    ['Д = Новый Структура("А,Б", 1, 2); Д.А = Д.А + Д.Б; Д.б = 5; Т = ""; Для Каждого КЗ Из Д Цикл Т = Т + КЗ.Ключ + "=" + КЗ.Значение + ";"; КонецЦикла; Возврат Т;', 'str А=3;б=5;'],
    ['Д = Новый Структура; Д.Вставить("Имя", "x"); Д.Имя = Д.Имя + "y"; Возврат Д.Имя;', 'str xy'],
    // A new field is an error; so is a write to a fixed structure.
    ['Д = Новый Структура("А", 1); Д.Б = 2; Возврат Д.А;', null],
    ['Д = Новый ФиксированнаяСтруктура("А", 1); Д.А = 2; Возврат Д.А;', null],
    // Rows: a column never written is empty; typed columns convert; Неопределено empties a typed cell.
    ['Т = Новый ТаблицаЗначений; Т.Колонки.Добавить("А"); Т.Колонки.Добавить("Б", Новый ОписаниеТипов("Число")); С = Т.Добавить(); С.Б = "12"; Р = С.Б + 1; С.Б = Неопределено; Возврат Строка(Р) + "|" + Строка(С.Б) + "|" + Строка(С.А = Неопределено);', 'str 13|0|Да'],
    // Sorting by two keys, one descending; equal keys keep their order.
    ['Т = Новый ТаблицаЗначений; Т.Колонки.Добавить("Г"); Т.Колонки.Добавить("Н"); Для Инд = 1 По 9 Цикл С = Т.Добавить(); С.Г = Инд % 3; С.Н = Инд; КонецЦикла; Т.Сортировать("Г Убыв, Н"); Р = ""; Для Каждого С Из Т Цикл Р = Р + С.Н; КонецЦикла; Возврат Р + "|" + Т.Итог("Н");', 'str 258147369|45'],
    // A tree: rows of rows and their parent.
    ['Д = Новый ДеревоЗначений; Д.Колонки.Добавить("Имя"); Р = Д.Строки.Добавить(); Р.Имя = "К"; П = Р.Строки.Добавить(); П.Имя = "Д"; Возврат П.Родитель.Имя + П.Имя + Р.Строки.Количество();', 'str КД1'],
    // A column of a collection type holds a new collection in each new row.
    ['Т = Новый ТаблицаЗначений; Т.Колонки.Добавить("М", Новый ОписаниеТипов("Массив")); С = Т.Добавить(); С.М.Добавить(1); С2 = Т.Добавить(); Возврат С.М.Количество() + С2.М.Количество();', 'num 1'],
  ];
  const wrong = [];
  for (const [body, want] of cases) {
    const r = both(body);
    if (want === null ? !r.text.startsWith('error ') : r.text !== want) wrong.push(body + ' => ' + r.text);
  }
  assert.deepEqual(wrong, []);
});

// V8 reads the fields of an object fast while it keeps one shape (map); a field
// added during a run (this.x ||= ...) gives each run its own order of shapes and
// made the whole interpreter several tens of percent slower.
test('an analyzer has every field from the start: a run of forks, loops, Попытка and calls adds none', () => {
  const FORM = 'Документ.Заказ.Форма.Форма';
  const module = ['&НаСервере', 'Процедура ПриСозданииНаСервере(Отказ, СтандартнаяОбработка)',
    '  Если Параметры.Свойство("Ключ") Тогда', '    Элементы.А.Видимость = Ложь;', '  КонецЕсли;',
    '  Для Каждого Строка Из Объект.Товары Цикл',
    '    Если Строка.Количество > 0 Тогда Элементы.Б.Видимость = Истина; Иначе Возврат; КонецЕсли;', '  КонецЦикла;',
    '  Попытка', '    Значение = Общий.Значение(Объект.Номер);', '  Исключение', '    Значение = 0;', '  КонецПопытки;',
    '  Элементы.В.Заголовок = ?(Значение = "1", "Да", "Нет");', 'КонецПроцедуры', ''].join('\n');
  const files = {
    'Documents/Заказ.xml': '<MetaDataObject><Document uuid="1"><Properties><Name>Заказ</Name></Properties><ChildObjects>'
      + '<TabularSection uuid="2"><Properties><Name>Товары</Name></Properties><ChildObjects><Attribute uuid="3"><Properties><Name>Количество</Name>'
      + '<Type><v8:Type>xs:decimal</v8:Type></Type></Properties></Attribute></ChildObjects></TabularSection></ChildObjects></Document></MetaDataObject>',
    'Documents/Заказ/Forms/Форма/Ext/Form.xml': '<Form xmlns="http://v8.1c.ru/8.3/xcf/logform"><Events><Event name="OnCreateAtServer">ПриСозданииНаСервере</Event></Events>'
      + '<ChildItems>' + ['А', 'Б', 'В'].map((n, i) => '<InputField name="' + n + '" id="' + (i + 2) + '"></InputField>').join('') + '</ChildItems>'
      + '<Attributes><Attribute name="Объект" id="1"><Type><v8:Type>cfg:DocumentObject.Заказ</v8:Type></Type><MainAttribute>true</MainAttribute></Attribute></Attributes></Form>',
    'Documents/Заказ/Forms/Форма/Ext/Form/Module.bsl': module,
    'CommonModules/Общий.xml': '<MetaDataObject><CommonModule><Properties><Server>true</Server></Properties></CommonModule></MetaDataObject>',
    'CommonModules/Общий/Ext/Module.bsl': 'Функция Значение(Х) Экспорт\n  Если Х = Неопределено Тогда ВызватьИсключение "нет"; КонецЕсли;\n  Возврат Строка(Х);\nКонецФункции\n',
  };
  const index = new ConfigIndex({ extensions: [], read: (owner, rel) => (owner ? null : files[rel] ?? null), commonModules: () => ['Общий'] });
  const analyzer = new FormAnalyzer(index, FORM, {});
  const fields = Object.keys(analyzer);
  const report = analyzer.run();
  assert.ok(report.effects.some((e) => e.item === 'В'), 'the run reached the end of the handler');
  assert.deepEqual(Object.keys(analyzer), fields);
});
