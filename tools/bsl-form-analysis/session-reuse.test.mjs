// The session a form opens in, as 1C has it: a function of a module with reuse of
// return values (ПовтИсп) runs once per argument values, and the functions fixed by
// the session (SESSION_FACTS, the data set's environment) are not run at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfigIndex } from './config-index.mjs';
import { FormAnalyzer } from './form-interpreter.mjs';

const FORM = 'Документ.Заказ.Форма.Форма';
const flags = (o) => '<MetaDataObject><CommonModule><Properties>'
  + Object.entries(o).map(([k, v]) => '<' + k + '>' + v + '</' + k + '>').join('') + '</Properties></CommonModule></MetaDataObject>';
const server = (reuse) => flags({ Global: false, ClientManagedApplication: false, Server: true, ExternalConnection: true, ServerCall: false, ReturnValuesReuse: reuse });

// A function whose value the analysis does not know (a query), and a heavy one.
const DATA = 'Функция ЕстьДоступ(Вид) Экспорт\n  Запрос = Новый Запрос("ВЫБРАТЬ 1");\n  Возврат НЕ Запрос.Выполнить().Пустой();\nКонецФункции\n';
const HEAVY = 'Функция Настройки() Экспорт\n  Итог = 0;\n  Для Сч = 1 По 2000 Цикл\n    Итог = Итог + Сч;\n  КонецЦикла;\n  Возврат Итог;\nКонецФункции\n';
const LONG = 'Функция ЭтоСеансДлительнойОперации() Экспорт\n  Возврат Права.ЕстьДоступ("Фон");\nКонецФункции\n'
  + 'Функция ВФоне() Экспорт\n  Возврат ЭтоСеансДлительнойОперации();\nКонецФункции\n';

function source(module, modules) {
  const form = '<Form xmlns="http://v8.1c.ru/8.3/xcf/logform"><Events><Event name="OnCreateAtServer">ПриСозданииНаСервере</Event></Events>'
    + '<ChildItems>' + ['А', 'Б', 'В'].map((n, i) => '<InputField name="' + n + '" id="' + (i + 2) + '"></InputField>').join('') + '</ChildItems>'
    + '<Attributes><Attribute name="Объект" id="1"><Type><v8:Type>cfg:DocumentObject.Заказ</v8:Type></Type><MainAttribute>true</MainAttribute></Attribute></Attributes></Form>';
  const files = {
    'Documents/Заказ.xml': '<MetaDataObject><Document uuid="1"><Properties><Name>Заказ</Name></Properties></Document></MetaDataObject>',
    'Documents/Заказ/Forms/Форма/Ext/Form.xml': form,
    'Documents/Заказ/Forms/Форма/Ext/Form/Module.bsl': '&НаСервере\nПроцедура ПриСозданииНаСервере(Отказ, СтандартнаяОбработка)\n' + module + '\nКонецПроцедуры\n',
  };
  for (const [name, [xml, text]] of Object.entries(modules)) {
    files['CommonModules/' + name + '.xml'] = xml;
    files['CommonModules/' + name + '/Ext/Module.bsl'] = text;
  }
  return { extensions: [], read: (owner, rel) => (owner ? null : files[rel] ?? null), commonModules: () => Object.keys(modules) };
}

const MODULES = {
  Права: [server('DontUse'), DATA],
  НастройкиПовтИсп: [server('DuringSession'), HEAVY],
  НастройкиБезКэша: [server('DontUse'), HEAVY],
  СтандартныеПодсистемыПовтИсп: [server('DuringSession'), LONG],
};
const run = (module, mocks) => new FormAnalyzer(new ConfigIndex(source(module, MODULES)), FORM, { mocks }).run();
const prop = (r, item, p) => r.effects.filter((e) => e.op === 'setProp' && e.item === item && e.prop === p).map((e) => [e.value, e.cond.length]);

// Twenty calls on both paths of a condition the analysis does not know.
const calls = (module) => 'Для Н = 1 По 10 Цикл\n  Если Права.ЕстьДоступ("Склад") Тогда\n    Элементы.А.Заголовок = Строка(' + module + '.Настройки());\n'
  + '  Иначе\n    Элементы.Б.Заголовок = Строка(' + module + '.Настройки());\n  КонецЕсли;\nКонецЦикла;';

test('a ПовтИсп function runs once for the session, whatever path calls it', () => {
  const reused = run(calls('НастройкиПовтИсп'));
  const plain = run(calls('НастройкиБезКэша'));
  assert.deepEqual(prop(reused, 'А', 'Заголовок'), prop(plain, 'А', 'Заголовок'));
  assert.equal(prop(reused, 'Б', 'Заголовок')[0][0].split(String.fromCharCode(160)).join(' '), '"2 001 000"');
  // One run of the 2000 rounds instead of one per call.
  assert.ok(reused.steps * 5 < plain.steps, reused.steps + ' vs ' + plain.steps);
});

test('a function fixed by the session is not run: a form opens in a user session', () => {
  const r = run('Элементы.А.Видимость = Не СтандартныеПодсистемыПовтИсп.ЭтоСеансДлительнойОперации();\nЭлементы.Б.Видимость = СтандартныеПодсистемыПовтИсп.ВФоне();');
  assert.deepEqual(prop(r, 'А', 'Видимость'), [['Истина', 0]]);
  // The module's own call takes the session's value too.
  assert.deepEqual(prop(r, 'Б', 'Видимость'), [['Ложь', 0]]);
  // The data set's environment replaces it.
  const background = run('Элементы.А.Видимость = СтандартныеПодсистемыПовтИсп.ЭтоСеансДлительнойОперации();',
    { environment: { 'СтандартныеПодсистемыПовтИсп.ЭтоСеансДлительнойОперации': true } });
  assert.deepEqual(prop(background, 'А', 'Видимость'), [['Истина', 0]]);
});

test('a ПовтИсп value the analysis cannot compute is asked of the base once; evals answer it', () => {
  const MOD = { ...MODULES, ДоступПовтИсп: [server('DuringSession'), 'Функция Можно() Экспорт\n  Возврат Права.ЕстьДоступ("Склад");\nКонецФункции\n'] };
  const go = (mocks) => new FormAnalyzer(new ConfigIndex(source('Элементы.А.Видимость = ДоступПовтИсп.Можно();\nЭлементы.Б.Видимость = ДоступПовтИсп.Можно();', MOD)), FORM, { mocks }).run();
  const r = go();
  assert.equal(r.baseCalls.filter((c) => c.key === 'ДоступПовтИсп.Можно()').length, 1);
  const after = go({ evals: { 'ДоступПовтИсп.Можно()': false } });
  assert.deepEqual([...prop(after, 'А', 'Видимость'), ...prop(after, 'Б', 'Видимость')], [['Ложь', 0], ['Ложь', 0]]);
});
