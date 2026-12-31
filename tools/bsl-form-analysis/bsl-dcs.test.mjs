// The data composition put into a value table or tree, against the answers of 1C 8.3.27.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openCode, run } from '../bslrun/api.mjs';

const RECORDED = JSON.parse(fs.readFileSync(new URL('./bsl-dcs.1c.json', import.meta.url), 'utf8'));
const nbsp = (t) => String(t).split('\u00a0').join(' ');
const whole = (code) => code.replace(/‹(\w+)›/g, (_, name) => RECORDED.parts[name]);
const body = (code) => 'Функция Т(Парам = Неопределено) Экспорт\nРезультат = "";\nПопытка\n' + whole(code)
  + '\nИсключение\nРезультат = "ОШИБКА: " + КраткоеПредставлениеОшибки(ИнформацияОбОшибке());\nКонецПопытки;\nВозврат СтрЗаменить(СтрЗаменить(Строка(Результат), Символы.ПС, "¶"), Символы.ВК, "§");\nКонецФункции';
const status = (code) => run(openCode(body(code)), { method: 'Т' }).status;

test('the composition answers as 1C does', () => {
  for (const [name, c] of Object.entries(RECORDED.cases)) {
    const r = run(openCode(body(c.code)), { method: 'Т' });
    assert.equal(r.status, 'done', name + ' ' + (r.error || JSON.stringify(r.questions)));
    assert.equal(nbsp(r.value.text), c.want, name);
  }
});

test('what is not followed is asked, never given wrong', () => {
  const base = '‹data›‹scheme›‹composer›';
  const field = 'Ф = Н.Выбор.Элементы.Добавить(Тип("ВыбранноеПолеКомпоновкиДанных")); Ф.Поле = Новый ПолеКомпоновкиДанных("Т"); ';
  const group = 'Г = Н.Структура.Добавить(Тип("ГруппировкаКомпоновкиДанных")); Г.Выбор.Элементы.Добавить(Тип("АвтоВыбранноеПолеКомпоновкиДанных")); ';
  const count = 'Результат = Т9.Количество();';
  assert.equal(status(base + field + group + '‹run›' + count), 'done');
  assert.equal(status(base + field + group + 'Ф = Г.ПоляГруппировки.Элементы.Добавить(Тип("ПолеГруппировкиКомпоновкиДанных")); Ф.Поле = Новый ПолеКомпоновкиДанных("Т"); Ф.ТипГруппировки = ТипГруппировкиКомпоновкиДанных.Иерархия; ‹run›' + count), 'done');
  assert.equal(status(base + field + group + field.replace('"Т"', '"СистемныеПоля.НомерПоПорядку"') + '‹run›' + count), 'needs-answers');
  assert.equal(status(base + field + group + 'Если Парам = 1 Тогда Н.Выбор.Элементы.Очистить(); КонецЕсли; ‹run›' + count), 'needs-answers');
});
