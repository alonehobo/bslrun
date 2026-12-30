// ФабрикаXDTO over the packages of xdto-sample, against the answers of 1C 8.5.4.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openCode, run } from '../bslrun/api.mjs';

const RECORDED = JSON.parse(fs.readFileSync(new URL('./bsl-xdto.1c.json', import.meta.url), 'utf8'));
const base = fileURLToPath(new URL('./xdto-sample', import.meta.url));
const nbsp = (t) => String(t).split('\u00a0').join(' ');
const body = (code) => 'Функция Т(Парам = Неопределено) Экспорт\nРезультат = "";\nПопытка\n' + code
  + '\nИсключение\nРезультат = "ОШИБКА: " + КраткоеПредставлениеОшибки(ИнформацияОбОшибке());\nКонецПопытки;\nВозврат СтрЗаменить(СтрЗаменить(Строка(Результат), Символы.ПС, "¶"), Символы.ВК, "§");\nКонецФункции';

// The answers were recorded in 1C in this time zone: a date with an offset is given in the local time.
process.env.TZ = 'Asia/Yekaterinburg';

test('the factory answers as 1C does', () => {
  const { index } = openCode(body(''), { base });
  assert.ok(index);
  for (const [name, c] of Object.entries(RECORDED.cases)) {
    const r = run(openCode(body(c.code), { base }), { method: 'Т' });
    assert.equal(r.status, 'done', name + ' ' + (r.error || JSON.stringify(r.questions)));
    assert.equal(nbsp(r.value.text), c.want, name);
  }
});

test('without a configuration, or for a type of the platform not known here, the factory asks', () => {
  assert.equal(run(openCode(body('Результат = ТипЗнч(ФабрикаXDTO.Тип("u:a", "Б"));')), { method: 'Т' }).status, 'needs-answers');
  assert.equal(run(openCode(body('Результат = ТипЗнч(ФабрикаXDTO.Тип("http://v8.1c.ru/8.1/data/enterprise/current-config", "CatalogRef.А"));'), { base }), { method: 'Т' }).status, 'needs-answers');
});
