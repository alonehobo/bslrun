import test from 'node:test';
import assert from 'node:assert/strict';
import { layerMocks } from './mock-layers.mjs';

const A = 'Документы.Заказ.00000000-0000-0000-0000-00000000000a', B = 'Документы.Заказ.00000000-0000-0000-0000-00000000000b';

test('rows of a table are joined: objects by the reference, lines and records by their owner', () => {
  const system = { tables: {
    'Документ.Заказ': [{ Ссылка: A, Номер: '1', Сумма: 10 }, { Ссылка: B, Номер: '2' }],
    'Документ.Заказ.Товары': [{ Ссылка: A, НомерСтроки: 1, Цена: 5 }, { Ссылка: A, НомерСтроки: 2, Цена: 5 }, { Ссылка: B, НомерСтроки: 1, Цена: 7 }],
    'РегистрНакопления.Остатки': [{ Регистратор: A, НомерСтроки: 1 }, { Регистратор: A, НомерСтроки: 2 }, { Регистратор: B, НомерСтроки: 1 }],
    'РегистрСведений.Курсы': [{ Валюта: 'USD', Курс: 90 }],
  } };
  const own = { tables: {
    // The same reference in its other spelling.
    'документ.заказ': [{ ссылка: A.replace('Документы', 'Документ'), сумма: 20 }],
    'Документ.Заказ.Товары': [{ Ссылка: A, НомерСтроки: 1, Цена: 6 }],
    'РегистрНакопления.Остатки': [{ Регистратор: A, НомерСтроки: 1, Количество: 3 }],
    'РегистрСведений.Курсы': [{ Валюта: 'USD', Курс: 90 }, { Валюта: 'EUR', Курс: 100 }],
    'Справочник.Новый': [{ Ссылка: 'Справочники.Новый.Один' }],
  } };
  const text = JSON.stringify([system, own]);
  const { tables } = layerMocks([system, own]);
  assert.deepEqual(tables['Документ.Заказ'].map((x) => [x.Номер, x.Сумма]), [['1', 20], ['2', undefined]]);
  assert.deepEqual(tables['Документ.Заказ.Товары'].map((x) => x.Цена), [7, 6]);
  assert.deepEqual(tables['РегистрНакопления.Остатки'].map((x) => [x.Регистратор, x.Количество]), [[B, undefined], [A, 3]]);
  assert.deepEqual(tables['РегистрСведений.Курсы'].map((x) => x.Валюта), ['USD', 'EUR']);
  assert.equal(tables['Справочник.Новый'].length, 1);
  assert.equal(JSON.stringify([system, own]), text);
});

test('constants by name, other sections by key, the upper mock wins', () => {
  const m = layerMocks([
    { tables: { Константы: [{ Валюта: 'USD', Префикс: 'А' }] }, options: { Склады: true, Цены: true }, values: { 'Х()': 1 }, emptyTables: true },
    { tables: { Константы: [{ валюта: 'EUR' }] }, options: { склады: false } },
    { now: '2026-01-01' },
  ]);
  assert.deepEqual(m, { tables: { Константы: [{ Валюта: 'EUR', Префикс: 'А' }] }, options: { Склады: false, Цены: true }, values: { 'Х()': 1 }, emptyTables: true, now: '2026-01-01' });
  assert.deepEqual(layerMocks([undefined, null]), {});
  assert.throws(() => layerMocks([{}, []]), /ожидается объект JSON/);
});
