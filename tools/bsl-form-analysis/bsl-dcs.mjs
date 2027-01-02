// Data composition in a run of the code: the scheme (made by the code or read from Template.xml),
// the settings and their composer, the result put into a value table or tree. Compared with
// 1C 8.3.27 (bsl-dcs.1c.json). What is not followed (tables, folders of fields, periods, hierarchy…)
// leaves the result unknown, a spreadsheet document composed always is.
import { qrFieldNames } from './query-result-types.mjs';
import { hostRec, hSet, hStr, hOk } from './bsl-host.mjs';
import { xmlNodes, xmlReaderAt, xmlReaderPass } from './bsl-xml.mjs';
import { bi_periodPresentation, decOp } from './bsl-builtins.mjs';
import { canonRef } from './mocks.mjs';
import { dcqPrune } from './bsl-dcs-query.mjs';
import { dcAsksBalance, dcBalances, dcRoleOf } from './bsl-dcs-balance.mjs';
import { dcDataParams, dcDayOnly, dcGivesList, dcLike, dcListText, dcLooksAround, dcMarkCalls, dcMoreCalls, dcNests, dcPlaces, dcQueryText } from './bsl-dcs-functions.mjs';

class DcUnknown extends Error {}
export const dcUnknown = (why) => { throw new DcUnknown(typeof why === 'string' ? why : ''); };
export const dcTry = (f) => { try { return f(); } catch (e) { if (e instanceof DcUnknown) return null; throw e; } };
// An expression 1C itself fails to count: the cell has the words of the error for its value, whatever the rest of the expression is.
class DcSpoiled extends DcUnknown {}
export const dcSpoil = (text) => { throw new DcSpoiled(text); };
export const dcShown = (h, f) => { try { return f(); } catch (e) { if (e instanceof DcSpoiled) return { ...h.str(e.message), spoiled: true }; throw e; } };
// In a collection of values it leaves nothing.
const dcBlank = (f) => { try { return f(); } catch (e) { if (e instanceof DcSpoiled) return { k: 'null' }; throw e; } };
// { value } or { why } — what is not followed here, in words.
export const dcWhy = (f) => { try { return { value: f() }; } catch (e) { if (e instanceof DcUnknown) return { why: e.message || 'настройка компоновки, которую программа не поддерживает' }; throw e; } };
export const dcFail = (h, text) => h.fail(text, h.hostNode);

// ---------- the model ----------
// kind: { type, props: { key: [ru, en, default | { node } | { list }] }, soft: properties that change no data }
const DC_ENUM = (t) => ({ k: 'enum', text: t });
const DC_STR = { k: 'str', v: '' }, DC_TRUE = { k: 'bool', v: true }, DC_FALSE = { k: 'bool', v: false }, DC_UNDEF = { k: 'undef' };
const dcField = (name) => ({ k: 'enum', text: 'Поле(' + name + ')', field: name });
export const dcParameter = (name) => ({ k: 'enum', text: 'Параметр(' + name + ')', field: name, dcsParam: true });
const DC_SOFT = /^(выражениепредставления|presentationexpression|представление|presentation|режимотображения|viewmode|идентификаторпользовательскойнастройки|usersettingid|представлениепользовательскойнастройки|usersettingpresentation|расположение|placement|состояние|state|типзначения|valuetype|оформление|appearance|параметрыредактирования|editparameters|картинка|запрещатьнезаполненныезначения|denyincompletevalues|выражениеупорядочивания|типисточникаданных|datasourcetype|строкасоединения|connectionstring|доступныезначения|availablevalues|включатьвдоступныеполя|includeinavailablefields|доступенсписокзначений|valuelistallowed)$/;
const DC_USE = ['Использование', 'Use', DC_TRUE], DC_NAME = ['Имя', 'Name', DC_STR], DC_TITLE = ['Заголовок', 'Title', DC_STR];
const DC_KINDS = {
  schema: { type: 'СхемаКомпоновкиДанных', props: { sources: ['ИсточникиДанных', 'DataSources', { list: 'sources' }], sets: ['НаборыДанных', 'DataSets', { list: 'sets' }], links: ['СвязиНаборовДанных', 'DataSetLinks', { list: 'links' }],
    calcs: ['ВычисляемыеПоля', 'CalculatedFields', { list: 'calcs' }], totals: ['ПоляИтога', 'TotalFields', { list: 'totals' }], params: ['Параметры', 'Parameters', { list: 'params' }],
    variants: ['ВариантыНастроек', 'SettingVariants', { list: 'variants' }], settings: ['НастройкиПоУмолчанию', 'DefaultSettings', { node: 'settings' }], nested: ['ВложенныеСхемыКомпоновкиДанных', 'NestedDataCompositionSchemas', { list: 'nestedSchemas' }] } },
  nestedSchema: { type: 'ВложеннаяСхемаКомпоновкиДанных', props: { name: DC_NAME, title: DC_TITLE, schema: ['Схема', 'Schema', { node: 'schema' }], settings: ['Настройки', 'Settings', { node: 'settings' }] } },
  source: { type: 'ИсточникДанныхСхемыКомпоновкиДанных', props: { name: DC_NAME } },
  setQuery: { type: 'НаборДанныхЗапросСхемыКомпоновкиДанных', props: { name: DC_NAME, source: ['ИсточникДанных', 'DataSource', DC_STR], query: ['Запрос', 'Query', DC_STR], auto: ['АвтоЗаполнениеДоступныхПолей', 'AutoFillAvailableFields', DC_TRUE], fields: ['Поля', 'Fields', { list: 'fields' }] } },
  setObject: { type: 'НаборДанныхОбъектСхемыКомпоновкиДанных', props: { name: DC_NAME, source: ['ИсточникДанных', 'DataSource', DC_STR], object: ['ИмяОбъекта', 'ObjectName', DC_STR], fields: ['Поля', 'Fields', { list: 'fields' }] } },
  setUnion: { type: 'НаборДанныхОбъединениеСхемыКомпоновкиДанных', props: { name: DC_NAME, sets: ['Элементы', 'Items', { list: 'sets' }], fields: ['Поля', 'Fields', { list: 'fields' }] } },
  field: { type: 'ПолеНабораДанныхСхемыКомпоновкиДанных', props: { field: ['Поле', 'Field', DC_STR], path: ['ПутьКДанным', 'DataPath', DC_STR], title: DC_TITLE, orders: ['ВыраженияУпорядочивания', 'OrderExpressions', { list: 'orders' }], look: ['Оформление', 'Appearance', { node: 'appearance' }] } },
  orderExpr: { type: 'ВыражениеУпорядочиванияКомпоновкиДанных', props: { expr: ['Выражение', 'Expression', DC_STR], dir: ['ТипУпорядочивания', 'OrderType', DC_ENUM('НаправлениеСортировкиКомпоновкиДанных.Возр')], auto: ['Автоупорядочивание', 'AutoOrder', DC_FALSE] } },
  link: { type: 'СвязьНаборовДанныхСхемыКомпоновкиДанных', props: { from: ['НаборДанныхИсточник', 'SourceDataSet', DC_STR], to: ['НаборДанныхПриемник', 'DestinationDataSet', DC_STR], fromExpr: ['ВыражениеИсточник', 'SourceExpression', DC_STR], toExpr: ['ВыражениеПриемник', 'DestinationExpression', DC_STR] } },
  calc: { type: 'ВычисляемоеПолеСхемыКомпоновкиДанных', props: { path: ['ПутьКДанным', 'DataPath', DC_STR], expr: ['Выражение', 'Expression', DC_STR], title: DC_TITLE, orders: ['ВыраженияУпорядочивания', 'OrderExpressions', { list: 'orders' }], look: ['Оформление', 'Appearance', { node: 'appearance' }] } },
  total: { type: 'ПолеИтогаСхемыКомпоновкиДанных', props: { path: ['ПутьКДанным', 'DataPath', DC_STR], expr: ['Выражение', 'Expression', DC_STR], groups: ['Группировки', 'Groups', { list: 'texts' }] } },
  param: { type: 'ПараметрСхемыКомпоновкиДанных', props: { name: DC_NAME, title: DC_TITLE, value: ['Значение', 'Value', DC_UNDEF], restricted: ['ОграничениеИспользования', 'UseRestriction', DC_FALSE], expr: ['Выражение', 'Expression', DC_STR], use: ['Использование', 'Use', DC_ENUM('ИспользованиеПараметраКомпоновкиДанных.Авто')] } },
  variant: { type: 'ВариантНастроекКомпоновкиДанных', props: { name: DC_NAME, title: ['Представление', 'Presentation', DC_STR], settings: ['Настройки', 'Settings', { node: 'settings' }] } },
  settings: { type: 'НастройкиКомпоновкиДанных', props: { selection: ['Выбор', 'Selection', { node: 'selection' }], filter: ['Отбор', 'Filter', { node: 'filter' }], order: ['Порядок', 'Order', { node: 'order' }], structure: ['Структура', 'Structure', { list: 'structure' }],
    data: ['ПараметрыДанных', 'DataParameters', { node: 'data' }], output: ['ПараметрыВывода', 'OutputParameters', { node: 'output' }], look: ['УсловноеОформление', 'ConditionalAppearance', { node: 'look' }], user: ['ПользовательскиеПоля', 'UserFields', { node: 'userFields' }] } },
  userFields: { type: 'ПользовательскиеПоляКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'userFields' }] } },
  userExpr: { type: 'ПользовательскоеПолеВыражениеКомпоновкиДанных', props: { title: DC_TITLE, path: ['ПутьКДанным', 'DataPath', DC_STR], detail: ['ВыражениеДетальныхЗаписей', 'DetailExpression', DC_STR], total: ['ВыражениеИтоговыхЗаписей', 'TotalExpression', DC_STR] } },
  userCase: { type: 'ПользовательскоеПолеВыборКомпоновкиДанных', props: { title: DC_TITLE, path: ['ПутьКДанным', 'DataPath', DC_STR], cases: ['Варианты', 'Cases', { node: 'userCases' }] } },
  userCases: { type: 'ВариантыПользовательскогоПоляВыборКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'userCases' }] } },
  userOne: { type: 'ВариантПользовательскогоПоляВыборКомпоновкиДанных', props: { use: DC_USE, filter: ['Отбор', 'Filter', { node: 'filter' }], value: ['Значение', 'Value', DC_UNDEF], shown: ['Представление', 'Presentation', DC_STR] } },
  selection: { type: 'ВыбранныеПоляКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'selection' }] } },
  filter: { type: 'ОтборКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'filter' }] } },
  order: { type: 'ПорядокКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'order' }] } },
  look: { type: 'УсловноеОформлениеКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'look' }] } },
  data: { type: 'ЗначенияПараметровДанныхКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'data' }] } },
  output: { type: 'ЗначенияПараметровВыводаКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'data' }] } },
  groupFields: { type: 'ПоляГруппировкиКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'groupFields' }] } },
  selected: { type: 'ВыбранноеПолеКомпоновкиДанных', props: { use: DC_USE, field: ['Поле', 'Field', DC_UNDEF], title: DC_TITLE } },
  selectedAuto: { type: 'АвтоВыбранноеПолеКомпоновкиДанных', props: { use: DC_USE } },
  selectedGroup: { type: 'ГруппаВыбранныхПолейКомпоновкиДанных', props: { use: DC_USE, title: DC_TITLE, placement: ['Расположение', 'Placement', DC_ENUM('РасположениеПоляКомпоновкиДанных.Авто')], items: ['Элементы', 'Items', { list: 'selection' }] } },
  filterItem: { type: 'ЭлементОтбораКомпоновкиДанных', props: { use: DC_USE, left: ['ЛевоеЗначение', 'LeftValue', DC_UNDEF], op: ['ВидСравнения', 'ComparisonType', DC_ENUM('ВидСравненияКомпоновкиДанных.Равно')], right: ['ПравоеЗначение', 'RightValue', DC_UNDEF], view: ['РежимОтображения', 'ViewMode', DC_ENUM('РежимОтображенияЭлементаНастройкиКомпоновкиДанных.БыстрыйДоступ')], text: ['Представление', 'Presentation', DC_STR] } },
  filterGroup: { type: 'ГруппаЭлементовОтбораКомпоновкиДанных', props: { use: DC_USE, op: ['ТипГруппы', 'GroupType', DC_ENUM('ТипГруппыЭлементовОтбораКомпоновкиДанных.ГруппаИ')], text: ['Представление', 'Presentation', DC_STR], items: ['Элементы', 'Items', { list: 'filter' }] } },
  orderItem: { type: 'ЭлементПорядкаКомпоновкиДанных', props: { use: DC_USE, field: ['Поле', 'Field', { ...DC_ENUM('Поле()'), field: '' }], dir: ['ТипУпорядочивания', 'OrderType', DC_ENUM('НаправлениеСортировкиКомпоновкиДанных.Возр')] } },
  orderAuto: { type: 'АвтоЭлементПорядкаКомпоновкиДанных', props: { use: DC_USE } },
  group: { type: 'ГруппировкаКомпоновкиДанных', props: { use: DC_USE, name: DC_NAME, fields: ['ПоляГруппировки', 'GroupFields', { node: 'groupFields' }], selection: ['Выбор', 'Selection', { node: 'selection' }], filter: ['Отбор', 'Filter', { node: 'filter' }], order: ['Порядок', 'Order', { node: 'order' }],
    structure: ['Структура', 'Structure', { list: 'structure' }], output: ['ПараметрыВывода', 'OutputParameters', { node: 'output' }], look: ['УсловноеОформление', 'ConditionalAppearance', { node: 'look' }] } },
  table: { type: 'ТаблицаКомпоновкиДанных', props: { use: DC_USE, name: DC_NAME, selection: ['Выбор', 'Selection', { node: 'selection' }], rows: ['Строки', 'Rows', { list: 'structure' }], columns: ['Колонки', 'Columns', { list: 'structure' }], output: ['ПараметрыВывода', 'OutputParameters', { node: 'output' }], look: ['УсловноеОформление', 'ConditionalAppearance', { node: 'look' }] } },
  chart: { type: 'ДиаграммаКомпоновкиДанных', props: { use: DC_USE, name: DC_NAME, selection: ['Выбор', 'Selection', { node: 'selection' }], series: ['Серии', 'Series', { list: 'structure' }], points: ['Точки', 'Points', { list: 'structure' }], output: ['ПараметрыВывода', 'OutputParameters', { node: 'output' }] } },
  nested: { type: 'НастройкиВложенногоОбъектаКомпоновкиДанных', props: { use: DC_USE, name: DC_NAME, id: ['ИдентификаторОбъекта', 'ObjectID', DC_STR], settings: ['Настройки', 'Settings', { node: 'settings' }] } },
  groupField: { type: 'ПолеГруппировкиКомпоновкиДанных', props: { use: DC_USE, field: ['Поле', 'Field', DC_UNDEF], kind: ['ТипГруппировки', 'GroupType', DC_ENUM('ТипГруппировкиКомпоновкиДанных.БезИерархии')], add: ['ТипДополнения', 'AdditionType', DC_ENUM('ТипДополненияПериодаКомпоновкиДанных.БезДополнения')],
    from: ['НачалоПериода', 'BeginOfPeriod', { k: 'date', v: '00010101000000' }], to: ['КонецПериода', 'EndOfPeriod', { k: 'date', v: '00010101000000' }] } },
  groupAuto: { type: 'АвтоПолеГруппировкиКомпоновкиДанных', props: { use: DC_USE } },
  value: { type: 'ЗначениеПараметраНастроекКомпоновкиДанных', props: { use: ['Использование', 'Use', DC_FALSE], param: ['Параметр', 'Parameter', DC_UNDEF], value: ['Значение', 'Value', DC_UNDEF] } },
  lookItem: { type: 'ЭлементУсловногоОформленияКомпоновкиДанных', props: { use: DC_USE, filter: ['Отбор', 'Filter', { node: 'filter' }], fields: ['Поля', 'Fields', { node: 'lookFields' }], look: ['Оформление', 'Appearance', { node: 'appearance' }],
    ...Object.fromEntries([['Группировке', 'Group'], ['ИерархическойГруппировке', 'HierarchicalGroup'], ['ОбщемИтоге', 'Overall'], ['ЗаголовкеПолей', 'FieldsHeader'], ['Заголовке', 'Header'], ['Параметрах', 'Parameters'], ['Отборе', 'Filter'], ['ЗаголовкеПолейРесурсов', 'ResourceFieldsHeader'], ['ЗаголовкеОбщегоИтога', 'OverallHeader'], ['ЗаголовкеПолейРесурсовОбщегоИтога', 'OverallResourceFieldsHeader']]
      .map(([ru, en]) => ['useIn' + en, ['ИспользоватьВ' + ru, 'UseIn' + en, DC_ENUM('ИспользованиеУсловногоОформленияКомпоновкиДанных.Использовать')]])) } },
  lookFields: { type: 'ОформляемыеПоляКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'lookFields' }] } },
  lookField: { type: 'ОформляемоеПолеКомпоновкиДанных', props: { use: DC_USE, field: ['Поле', 'Field', DC_UNDEF] } },
  appearance: { type: 'ОформлениеКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'data' }] } },
  user: { type: 'ПользовательскиеНастройкиКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'user' }] } },
};
// Collections: the kinds they hold; one — Добавить() without a type.
const DC_LISTS = {
  sources: { type: 'ИсточникиДанныхСхемыКомпоновкиДанных', one: 'source' }, sets: { type: 'НаборыДанныхСхемыКомпоновкиДанных', kinds: ['setQuery', 'setObject', 'setUnion'] }, fields: { type: 'ПоляНабораДанныхСхемыКомпоновкиДанных', kinds: ['field'], one: 'field' }, orders: { type: 'ВыраженияУпорядочиванияКомпоновкиДанных', one: 'orderExpr' },
  links: { type: 'СвязиНаборовДанныхСхемыКомпоновкиДанных', one: 'link' }, calcs: { type: 'ВычисляемыеПоляСхемыКомпоновкиДанных', one: 'calc' }, totals: { type: 'ПоляИтогаСхемыКомпоновкиДанных', one: 'total' }, params: { type: 'ПараметрыСхемыКомпоновкиДанных', one: 'param' },
  variants: { type: 'ВариантыНастроекКомпоновкиДанных', one: 'variant' }, nestedSchemas: { type: 'ВложенныеСхемыКомпоновкиДанных', one: 'nestedSchema' }, texts: { type: 'ГруппировкиПоляИтогаСхемыКомпоновкиДанных', texts: true }, structure: { type: 'КоллекцияЭлементовСтруктурыНастроекКомпоновкиДанных', kinds: ['group', 'table', 'chart'], one: 'group' },
  selection: { type: 'КоллекцияВыбранныхПолейКомпоновкиДанных', kinds: ['selected', 'selectedAuto', 'selectedGroup'] }, filter: { type: 'КоллекцияЭлементовОтбораКомпоновкиДанных', kinds: ['filterItem', 'filterGroup'] }, order: { type: 'КоллекцияЭлементовПорядкаКомпоновкиДанных', kinds: ['orderItem', 'orderAuto'] },
  userFields: { type: 'КоллекцияПользовательскихПолейКомпоновкиДанных', kinds: ['userExpr', 'userCase'] }, userCases: { type: 'КоллекцияВариантовПользовательскогоПоляВыборКомпоновкиДанных', one: 'userOne' },
  look: { type: 'КоллекцияЭлементовУсловногоОформленияКомпоновкиДанных', one: 'lookItem' }, lookFields: { type: 'КоллекцияОформляемыхПолейКомпоновкиДанных', one: 'lookField' }, groupFields: { type: 'КоллекцияПолейГруппировкиКомпоновкиДанных', kinds: ['groupField', 'groupAuto'] }, data: { type: 'КоллекцияЗначенийПараметровКомпоновкиДанных', kinds: [] }, user: { type: 'КоллекцияЭлементовПользовательскихНастроекКомпоновкиДанных', kinds: [] },
};
// The output parameters 1C has, by the element: 1C 8.5.4; the values of its enumerations «Английское Русское».
const DC_OUT_ENUMS = { РасположениеИтоговКомпоновкиДанных: 'Auto Авто None Нет Begin Начало End Конец BeginAndEnd НачалоИКонец', РасположениеПолейГруппировкиКомпоновкиДанных: 'Together Вместе Separately Отдельно SeparatelyAndInTotalsOnly ОтдельноИТолькоВИтогах',
  РасположениеГруппировкиКомпоновкиДанных: 'Begin Начало None Нет End Конец BeginAndEnd НачалоИКонец', РасположениеРеквизитовКомпоновкиДанных: 'WithOwnerField ВместеСВладельцем Together Вместе SpecialPosition ВСпециальнойПозиции Separately Отдельно',
  РасположениеРесурсовКомпоновкиДанных: 'Horizontally Горизонтально Vertically Вертикально', ТипЗаголовкаПолейКомпоновкиДанных: 'Auto Авто Full Полный Short Краткий', ТипВыводаТекстаКомпоновкиДанных: 'Auto Авто Output Выводить DontOutput НеВыводить', ФиксацияКомпоновкиДанных: 'Auto Авто Use Использовать DontUse НеИспользовать', АвтоПозицияРесурсовКомпоновкиДанных: 'AfterAllFields ПослеВсехПолей DontUse НеИспользовать', ТипМакетаГруппировкиКомпоновкиДанных: 'Auto Авто Vertical Вертикальный Horizontal Горизонтальный', ВариантИспользованияГруппировкиКомпоновкиДанных: 'Auto Авто AdditionalInformation ДополнительнаяИнформация', ТипВыводаСортировкиКомпоновкиДанных: 'Auto Авто PictureOutput ВыводитьКартинку DontOutput НеВыводить',
  РасположениеПоляКомпоновкиДанных: 'Auto Авто Horizontally Горизонтально Vertically Вертикально Together Вместе SpecialColumn ОтдельнаяКолонка', ГоризонтальноеПоложение: 'Left Лево Center Центр Right Право Justify ПоШирине Auto Авто', ВертикальноеПоложение: 'Top Верх Center Центр Bottom Низ', ТипРазмещенияТекстаКомпоновкиДанных: 'Auto Авто Wrap Переносить Block Забивать Cut Обрезать Overflow Выступать' };
// Those of charts.
Object.assign(DC_OUT_ENUMS, { ТипДиаграммы: 'Column Гистограмма CeilGraph ИзометрическаяНепрерывная Stock Биржевая StackedBar ГистограммаСНакоплениемГоризонтальная OpenHighLowClose БиржеваяСвеча StackedColumn ГистограммаСНакоплением BarGraph Изометрическая RadarNormalizedArea РадарныйГрафикСОбластямиНормированный ConcaveSurface ВогнутаяПоверхность Waterfall Водопад Funnel Воронка TapeGraph ИзометрическаяЛента NormalizedFunnel ВоронкаНормированная NormalizedColumn3D ГистограммаНормированнаяОбъемная NormalizedFunnel3D ВоронкаНормированнаяОбъемная Funnel3D ВоронкаОбъемная NormalizedArea ГрафикСОбластямиНормированный Pie3D КруговаяОбъемная Surface Поверхность ConvexSurface ВыпуклаяПоверхность Column3D ГистограммаОбъемная Bar3D ГистограммаГоризонтальнаяОбъемная Bar ГистограммаГоризонтальная StackedArea ГрафикСОбластямиИНакоплением NormalizedColumn ГистограммаНормированная NormalizedBar ГистограммаНормированнаяГоризонтальная StackedLine ГрафикСНакоплением NormalizedBar3D ГистограммаНормированнаяГоризонтальнаяОбъемная StackedBar3D ГистограммаСНакоплениемГоризонтальнаяОбъемная StackedColumn3D ГистограммаСНакоплениемОбъемная Line График Step ГрафикПоШагам Area ГрафикСОбластями ShadedSurface ЗатененнаяПоверхность Gauge Измерительная PyramidGraph ИзометрическаяПирамида WireframeSurface КаркаснаяПоверхность Donut Кольцевая Donut3D КольцеваяОбъемная Pie Круговая Bubble Пузырьковая RadarLine РадарныйГрафик RadarStackedLine РадарныйГрафикСНакоплением RadarArea РадарныйГрафикСОбластями RadarStackedArea РадарныйГрафикСОбластямиИНакоплением Honeycomb Сотовая Scatter Точечная',
  ВидПодписейКДиаграмме: 'None Нет Value Значение Percent Процент ValuePercent ЗначениеПроцент ValueSize ЗначениеРазмер Series Серия SeriesValue СерияЗначение SeriesPercent СерияПроцент SeriesValuePercent СерияЗначениеПроцент SeriesValueSize СерияЗначениеРазмер SeriesSize СерияРазмер Point Точка PointValue ТочкаЗначение PointPercent ТочкаПроцент PointValuePercent ТочкаЗначениеПроцент PointValueSize ТочкаЗначениеРазмер PointSize ТочкаРазмер SeriesPoint СерияТочка SeriesPointValue СерияТочкаЗначение SeriesPointPercent СерияТочкаПроцент SeriesPointValuePercent СерияТочкаЗначениеПроцент SeriesPointValueSize СерияТочкаЗначениеРазмер SeriesPointSize СерияТочкаРазмер',
  РасположениеЛегендыДиаграммыКомпоновкиДанных: 'Right Право Left Лево Top Верх Bottom Низ None Нет', РасположениеРесурсовВДиаграммеКомпоновкиДанных: 'Auto Авто Series Серии Points Точки', РежимСглаживанияДиаграммы: 'None Нет SmoothCurve ГладкаяКривая',
  ПалитраЦветовДиаграммы: 'Auto Авто Gradient Градиентная Yellow Желтая Green Зеленая Soft Мягкая SoftAdaptive МягкаяАдаптивная Rich Насыщенная Orange Оранжевая Palette32 Палитра32 Palette8 Палитра8 Pastel Пастельная Custom Произвольная Gray Серая Blue Синяя Warm Теплая Cold Холодная Bright Яркая',
  ТипГрафическогоПредставленияСерииДиаграммы: 'Auto Авто Line График Column Гистограмма Column3D ГистограммаОбъемная Step ГрафикПоШагам Area ГрафикСОбластями' });
const DC_WORDS = Object.fromEntries(Object.entries(DC_OUT_ENUMS).map(([type, t]) => { const w = t.split(' '), pairs = w.flatMap((x, i) => (i % 2 ? [] : [[x, w[i + 1]]])); return [type, { ru: new Map(pairs), en: new Map(pairs.flatMap(([en, ru]) => [[ru.toLowerCase(), en], [en.toLowerCase(), en]])), first: pairs[0][1] }]; }));
const DC_OUT_TYPES = { РасположениеИтогов: 'РасположениеИтоговКомпоновкиДанных', РасположениеПолейГруппировки: 'РасположениеПолейГруппировкиКомпоновкиДанных', РасположениеГруппировки: 'РасположениеГруппировкиКомпоновкиДанных', РасположениеРеквизитов: 'РасположениеРеквизитовКомпоновкиДанных', РасположениеРесурсов: 'РасположениеРесурсовКомпоновкиДанных',
  ГоризонтальноеРасположениеОбщихИтогов: 'РасположениеИтоговКомпоновкиДанных', ВертикальноеРасположениеОбщихИтогов: 'РасположениеИтоговКомпоновкиДанных', ТипЗаголовкаПолей: 'ТипЗаголовкаПолейКомпоновкиДанных', ВыводитьЗаголовок: 'ТипВыводаТекстаКомпоновкиДанных', ВыводитьПараметрыДанных: 'ТипВыводаТекстаКомпоновкиДанных', ВыводитьОтбор: 'ТипВыводаТекстаКомпоновкиДанных',
  РасположениеОбщихИтогов: 'РасположениеИтоговКомпоновкиДанных', АвтоПозицияРесурсов: 'АвтоПозицияРесурсовКомпоновкиДанных', ТипМакета: 'ТипМакетаГруппировкиКомпоновкиДанных', ВариантИспользованияГруппировки: 'ВариантИспользованияГруппировкиКомпоновкиДанных', ВыводитьСортировку: 'ТипВыводаСортировкиКомпоновкиДанных',
  ФиксацияСлева: 'ФиксацияКомпоновкиДанных', ФиксацияСверху: 'ФиксацияКомпоновкиДанных', ГоризонтальноеПоложение: 'ГоризонтальноеПоложение', ВертикальноеПоложение: 'ВертикальноеПоложение', Размещение: 'ТипРазмещенияТекстаКомпоновкиДанных',
  ТипДиаграммы: 'ТипДиаграммы', 'ТипДиаграммы.ВидПодписей': 'ВидПодписейКДиаграмме', 'ТипДиаграммы.РасположениеЛегенды': 'РасположениеЛегендыДиаграммыКомпоновкиДанных', 'ТипДиаграммы.РасположениеРесурсов': 'РасположениеРесурсовВДиаграммеКомпоновкиДанных', 'ТипДиаграммы.РежимСглаживания': 'РежимСглаживанияДиаграммы', 'ТипДиаграммы.ПалитраЦветов': 'ПалитраЦветовДиаграммы', ТипГрафическогоПредставленияВДиаграмме: 'ТипГрафическогоПредставленияСерииДиаграммы' };
const DC_OUT_ALL = 'МакетОформления РасположениеИтогов РасположениеПолейГруппировки РасположениеГруппировки РасположениеРеквизитов РасположениеРесурсов ВертикальноеРасположениеОбщихИтогов ТипЗаголовкаПолей ВыводитьЗаголовок Заголовок АвтоПозицияРесурсов ВыводитьСортировку';
const DC_OUT = { settings: DC_OUT_ALL + ' ГоризонтальноеРасположениеОбщихИтогов ТипДиаграммы ВыводитьПараметрыДанных ВыводитьОтбор ФиксацияСлева ФиксацияСверху ТребуемаяАктуальностьДанных ТребуемоеВремяАктуальностиДанных ВыводитьАктуальностьДанных ВыводитьКопиюБазыДанных ИспользованиеКопийБазыДанных ИспользуемыеКопииБазыДанных ПлотностьСохраняемыхКартинок АвтоКомпоновкаРезультатаПриОткрытии АвтоКомпоновкаРезультатаПриИзмененииНастроек',
  group: DC_OUT_ALL + ' КоличествоЗаписей ПроцентЗаписей ТипМакета ТипДиаграммы ВыводитьОтбор ВариантИспользованияГруппировки', table: DC_OUT_ALL + ' ГоризонтальноеРасположениеОбщихИтогов',
  appearance: 'ЦветФона ЦветТекста ЦветВДиаграмме ЦветГраницы СтильГраницы СтильГраницы.Слева СтильГраницы.Сверху СтильГраницы.Справа СтильГраницы.Снизу Шрифт Отступ АвтоОтступ ГоризонтальноеПоложение ВертикальноеПоложение Размещение ОриентацияТекста Формат ВыделятьОтрицательные ОтметкаНезаполненного МинимальнаяШирина МаксимальнаяШирина РастягиватьПоГоризонтали ВесовойКоэффициентШирины МинимальнаяВысота МаксимальнаяВысота Текст Видимость Доступность ТолькоПросмотр Отображать'
    + ' ОтображатьГрафическоеПредставлениеДанныхВЛегендеДиаграммы ОтображатьГрафическоеПредставлениеДанныхВДиаграмме ЛинииТрендаВДиаграмме ЛинияВДиаграмме МаркерВДиаграмме ИндикаторВДиаграмме ИнформационнаяЛинияВДиаграмме ИнформационныйИнтервалВДиаграмме ВыводитьКартинку РазмерКартинки ПоложениеТекстаОтносительноКартинки ВертикальноеПоложениеКартинки ГоризонтальноеПоложениеКартинки ТипГрафическогоПредставленияВДиаграмме ТипНакопленияВДиаграмме ИспользуемаяОсьЗначенийВДиаграмме Картинка РазделительМножественныхЗначений ОтступСлева ОтступСправа ОтступСверху ОтступСнизу ТипОтметки ЦветОтметки РежимПодсветки НаправлениеСортировки' };
// The parameters of an output node with the names 1C has for it; null — not listed here (charts, columns).
function dcOutNames(n) { const above = dcUp(n), up = n.kind === 'appearance' ? 'appearance' : (above || {}).kind; if (up === 'group' && (dcUp(above) || {}).kind !== undefined && dcInTable(above)) return DC_OUT.group.replace(' ТипМакета ТипДиаграммы', '').replace('ВертикальноеРасположениеОбщихИтогов', 'РасположениеОбщихИтогов').split(' '); return DC_OUT[up] ? DC_OUT[up].split(' ') : null; }
// Whether a group is of the rows or the columns of a table.
const dcInTable = (n) => { for (let up = dcUp(n); up; up = dcUp(up)) { if (up.kind === 'table') return !n.up || n.up !== up.p.structure; if (up.kind !== 'group') return false; } return false; };
/** A value of an output parameter or of an appearance as the composer of a sheet takes it; undefined — not known. */
export function dcPlainOf(h, name, v) {
  if (v.plain !== undefined) return v.plain;
  const type = DC_OUT_TYPES[name];
  if (type) return v.k === 'enum' ? DC_WORDS[type].en.get(dcTail(v).toLowerCase()) : v.k === 'num' && name === 'Размещение' ? v.v : undefined;
  if (v.k === 'str' || v.k === 'bool') return v.v;
  if (v.k === 'num') return Number(v.v);
  if (v.k === 'undef' || v.k === 'null') return null;
  return h.lookPart ? h.lookPart(name, v) : undefined;
}
// box: lost — changed on a branch that may not run, unsure — holds a setting not followed.
export function dcNode(kind, up = null, box = up ? up.box : { lost: false, unsure: false }) {
  const n = { kind, up, box, p: {} };
  for (const [key, [, , d]] of Object.entries(DC_KINDS[kind].props)) n.p[key] = d.node ? dcNode(d.node, n, box) : d.list ? { list: d.list, up: n, box, items: [] } : d;
  // A new scheme has one variant, whose settings are those by default.
  if (kind === 'schema') { const v = dcNode('variant', n.p.variants); v.p.settings = n.p.settings; v.p.name = v.p.title = { k: 'unknown', text: 'имя варианта настроек' }; n.p.variants.items.push(v); }
  return n;
}
function dcCopy(x, up, box) {
  if (x.list) { const c = { list: x.list, up, box, items: [] }; c.items = x.items.map((i) => (i.kind ? dcCopy(i, c, box) : i)); return c; }
  const c = { kind: x.kind, up, box, p: {}, ...(x.id ? { id: x.id } : {}), ...(x.vt ? { vt: x.vt } : {}), ...(x.avail ? { avail: x.avail } : {}), ...(x.role ? { role: x.role } : {}), ...(x.folders ? { folders: x.folders } : {}), ...(x.of ? { of: x.of } : {}), ...(x.full ? { full: true } : {}), ...(x.gap ? { gap: x.gap } : {}), ...(x.nested ? { nested: x.nested } : {}), ...(x.pres ? { pres: x.pres } : {}), ...(x.templates ? { templates: x.templates } : {}), ...(x.extra ? { extra: new Map(x.extra) } : {}) };
  for (const [k, v] of Object.entries(x.p)) c.p[k] = v && (v.kind || v.list) ? dcCopy(v, c, box) : v;
  return c;
}
const dcFresh = (x) => dcCopy(x, null, { lost: x.box.lost, unsure: x.box.unsure });
function dcRec(h, node) {
  if (node.rec) return node.rec;
  const list = !!node.list;
  const r = hostRec(h, list ? DC_LISTS[node.list].type : DC_KINDS[node.kind].type, list ? DC_LIST : DC_NODE, {});
  r.dc = node;
  return (node.rec = r);
}
const dcWrap = (h, x) => (x && (x.kind || x.list) ? dcRec(h, x) : x);
function dcTouch(h, node) { if (h.forked()) node.box.lost = true; }
const dcOpen = (node) => { if (node.box.lost) dcUnknown('настройки, которые меняет код в невычисленной ветке'); return node; };
const dcProp = (kind, l) => Object.entries(DC_KINDS[kind].props).find(([, [ru, en]]) => ru.toLowerCase() === l || en.toLowerCase() === l);
const dcUp = (node) => { let x = node.up; while (x && x.list) x = x.up; return x; };

const DC_COMPARE = { 'Равно': 'Равно', 'НеРавно': 'Не равно', 'Больше': 'Больше', 'БольшеИлиРавно': 'Больше или равно', 'Меньше': 'Меньше', 'МеньшеИлиРавно': 'Меньше или равно', 'ВСписке': 'В списке', 'НеВСписке': 'Не в списке', 'ВИерархии': 'В группе', 'НеВИерархии': 'Не в группе',
  'ВСпискеПоИерархии': 'В группе из списка', 'НеВСпискеПоИерархии': 'Не в группе из списка', 'Содержит': 'Содержит', 'НеСодержит': 'Не содержит', 'Заполнено': 'Заполнено', 'НеЗаполнено': 'Не заполнено', 'НачинаетсяС': 'Начинается с', 'НеНачинаетсяС': 'Не начинается с', 'Подобно': 'Соответствует шаблону', 'НеПодобно': 'Не соответствует шаблону' };
/** Строка() of a part of the settings as 1C 8.5.4 gives it: «( А Равно "1" ИЛИ Б Заполнено ) И В Равно "2"», «П1, П2(убыв.)», «Установлено»; null — the name of its type or not known. */
export function dcTextOf(n, text) {
  if (n.list || n.box.lost) return null;
  const on = (list) => list.items.filter((e) => e.p.use.v !== false), field = (v) => (v && v.field != null ? v.field : null);
  // The titles of the parameters in use; those of the data are in the schema.
  if (['data', 'output', 'appearance'].includes(n.kind)) {
    const used = n.p.items.items.filter((e) => e.p.use.v === true).map((e) => e.p.param && e.p.param.field);
    return !used.length ? '' : n.kind === 'data' || used.some((f) => !f) ? null : used.map(dcTitle).join(', ');
  }
  if (n.kind === 'look') return on(n.p.items).length ? 'Установлено' : '';
  const joined = (list, one, by) => { const all = list.map(one); return all.every((t) => t != null) ? all.join(by) : null; };
  if (n.kind === 'selection' || n.kind === 'lookFields') return on(n.p.items).every((e) => e.p.field) ? joined(on(n.p.items), (e) => field(e.p.field), ', ') : null;
  if (n.kind === 'order') return on(n.p.items).every((e) => e.p.field) ? joined(on(n.p.items), (e) => field(e.p.field) + (/\.(Убыв|Desc)$/i.test(e.p.dir.text || '') ? '(убыв.)' : ''), ', ') : null;
  if (n.kind !== 'filter') return null;
  const own = (e) => (e.extra && e.extra.has('представление') ? text(e.extra.get('представление')) : e.p.text ? text(e.p.text) : '');
  const side = (v) => { if (v && v.dcsParam) return '"' + v.field + '"'; if (field(v) != null) return field(v); const t = text(v); return t == null ? null : '"' + t + '"'; };
  const level = (list, by) => joined(on(list), (e) => {
    const said = own(e);
    if (said !== '') return said;
    const op = String(e.p.op.text || '').replace(/^.*\./, '');
    if (e.kind === 'filterGroup') { const t = level(e.p.items, op === 'ГруппаИли' ? ' ИЛИ ' : ' И '); return t ? (op === 'ГруппаНе' ? 'НЕ ( ' : '( ') + t + ' )' : t; }
    const a = side(e.p.left), b = /Заполнено$/.test(op) ? '' : side(e.p.right);
    return a == null || b == null || !DC_COMPARE[op] ? null : a + ' ' + DC_COMPARE[op] + (b && ' ' + b);
  }, by);
  return level(n.p.items, ' И ');
}

const DC_NODE = {
  get: (h, rec, l) => dcTry(() => {
    const n = dcOpen(rec.dc), at = dcProp(n.kind, l);
    // The user's settings of a report made by its scheme: the elements are not built here.
    if (at && n.short) return null;
    if (at) return dcWrap(h, n.p[at[0]]);
    if (l === 'родитель' || l === 'parent') { if (n.up && n.up.up && n.up.up.kind === 'filter') return h.UNDEF; const up = dcUp(n); return up && (n.kind === 'group' || n.kind === 'filterItem') ? dcRec(h, up.kind === 'filter' ? n : up) : null; }
    if (l === 'дополнительныесвойства' || l === 'additionalproperties') return (n.more ||= h.structOf([], false));
    if (n.extra && n.extra.has(l)) return n.extra.get(l);
    if (/^доступныеполя|availablefields$/.test(l)) return dcAvailable(h, n);
    return n.kind === 'selected' && DC_ALIEN.has(l) ? undefined : null;
  }),
  set: (h, rec, l, value, name) => {
    const n = rec.dc, at = dcProp(n.kind, l), v = h.force(value);
    dcTouch(h, n);
    if (!at) {
      if (h.a.strict && DC_ALIEN.has(l)) dcFail(h, `Поле объекта не обнаружено (${name})`);
      (n.extra ||= new Map()).set(l, v);
      if (!DC_SOFT.test(l)) n.box.unsure = `свойство «${name || l}»`;
      return true;
    }
    const [key, [, , d]] = at;
    if (d.node || d.list) { n.box.unsure = true; return true; }
    if (key === 'field' && n.kind !== 'field') { if (['str', 'num', 'bool', 'date'].includes(v.k)) dcFail(h, 'Несоответствие типов'); if (v.field == null) n.box.unsure = true; }
    else if (d.k === 'bool' && v.k !== 'bool') n.box.unsure = true;
    else if (d.k === 'str' && v.k !== 'str') n.box.unsure = true;
    else if (v.k === 'unknown' || v.k === 'lazy') n.box.unsure = true;
    n.p[key] = v;
    return true;
  },
  // ЗаполнитьЗначенияСвойств.
  fields: (h, rec) => { const n = rec.dc; return [...Object.entries(DC_KINDS[n.kind].props).filter(([, [, , d]]) => !d.node && !d.list).map(([key, [ru]]) => [ru, n.box.lost ? null : n.p[key]]), ...(n.extra || [])]; },
  takes: (h, rec, name, value) => {
    const l = name.toLowerCase(), at = dcProp(rec.dc.kind, l);
    if (at ? at[1][2].node || at[1][2].list : !DC_SOFT.test(l)) return false;
    if (value.k === 'unknown') return null;
    return DC_NODE.set(h, rec, l, value, name);
  },
  spoil: (h, rec) => { rec.dc.box.lost = true; },
  method: (h, rec, l, args) => dcTry(() => {
    const n = dcOpen(rec.dc);
    // The items on, those of a group off left out, groups not counted (8.5.4).
    if (n.kind === 'filter' && (l === 'получитьколичествоиспользуемых' || l === 'getusedcount')) {
      const count = (list) => list.items.reduce((k, e) => k + (e.p.use.v === false ? 0 : e.p.items ? count(e.p.items) : 1), 0);
      return h.num(count(n.p.items));
    }
    if (n.kind === 'data' || n.kind === 'output' || n.kind === 'appearance') {
      const find = (x) => dcFindValue(n, x);
      if (l === 'найтизначениепараметра' || l === 'findparametervalue') return dcFoundValue(h, n, args[0]);
      if (l === 'установитьзначениепараметра' || l === 'setparametervalue') {
        let at = find(args[0]);
        dcTouch(h, n);
        if (typeof at === 'string') {
          const names = n.kind === 'data' ? null : dcOutNames(n);
          if (n.full || (names && !names.some((x) => x.toLowerCase() === at.toLowerCase()))) dcFail(h, 'Параметр с указанным именем не найден');
          at = dcPutValue(n, at);
        }
        at.p.value = h.force(args[1] || h.UNDEF);
        at.p.use = DC_TRUE;
        return h.UNDEF;
      }
    }
    if (n.kind === 'userExpr') {
      const m = /^(установить|получить|set|get)(выражение|представлениевыражения)?(детальных|итоговых|detail|total)(?:записей|recordexpression|recordsexpression|expression|recordexpressionpresentation)$/.exec(l);
      if (m) { const key = /^(детальных|detail)$/.test(m[3]) ? 'detail' : 'total', shown = /представление|presentation$/.test(l); if (/^(получить|get)$/.test(m[1])) return n.p[key]; if (shown) return h.UNDEF; const v = h.force(args[0] || h.UNDEF); dcTouch(h, n); if (v.k === 'str') n.p[key] = v; else n.box.unsure = 'выражение пользовательского поля'; return h.UNDEF; }
    }
    if (l === 'получитьколичествоиспользуемых' || l === 'getusedcount') return null;
    if (n.kind === 'schema') return null;
    return null;
  }),
};
const dcFindValue = (n, x) => { const name = x && x.k === 'enum' && x.field != null ? x.field : hStr(x); if (name == null) dcUnknown(); return n.p.items.items.find((i) => i.p.param.field.toLowerCase() === name.toLowerCase()) || name; };
function dcPutValue(n, name) {
  const item = dcNode('value', n.p.items);
  item.p.param = dcParameter(name);
  n.p.items.items.push(item);
  return item;
}
// 1C holds every parameter of the output, those not used too: one asked for is put in with its value by default.
function dcFoundValue(h, n, x) {
  const at = dcFindValue(n, x);
  if (typeof at !== 'string') return dcRec(h, at);
  if (n.kind === 'data') return n.full ? h.UNDEF : null;
  const names = dcOutNames(n);
  if (!names) return null;
  const name = names.find((q) => q.toLowerCase() === at.toLowerCase());
  if (!name) return h.UNDEF;
  const item = dcPutValue(n, name), type = DC_OUT_TYPES[name];
  item.p.value = type ? DC_ENUM(type + '.' + DC_WORDS[type].first) : name === 'Заголовок' || name === 'Текст' || name === 'Формат' ? DC_STR : name === 'МакетОформления' ? { k: 'str', v: 'Main' } : { k: 'unknown', text: 'значение параметра «' + name + '»' };
  return dcRec(h, item);
}
// A property no node of the settings has: only what was seen to fail in 1C counts.
const DC_ALIEN = new Set(['нет']);

const DC_LIST = {
  outOfRange: 'Значение индекса выходит за границы диапазона',
  items: (h, rec) => dcTry(() => dcOpen(rec.dc).items.map((x) => dcWrap(h, x))),
  get: (h, rec, l) => dcTry(() => {
    const list = dcOpen(rec.dc), at = list.items.find((x) => x.kind && x.p.name && x.p.name.k === 'str' && x.p.name.v.toLowerCase() === l);
    if (at) return dcRec(h, at);
    if (l === 'родитель' || l === 'parent') return null;
    if (['sets', 'params', 'variants', 'sources'].includes(list.list) && list.items.every((x) => x.p.name.k === 'str')) dcFail(h, 'Поле объекта не обнаружено (' + (h.hostNode && h.hostNode.name ? h.hostNode.name : l) + ')');
    return null;
  }),
  method: (h, rec, l, args) => {
    const r = dcTry(() => {
      const list = dcOpen(rec.dc), spec = DC_LISTS[list.list], items = list.items;
      const place = (x) => (x && x.k === 'num' ? Math.trunc(x.v) : x && x.dc ? items.indexOf(x.dc) : dcUnknown());
      const make = (x) => {
        if (spec.texts) { if (hStr(x) == null) dcUnknown(); return x; }
        if (!hOk(x)) return dcNode(spec.one || dcUnknown(), list);
        if (x.k !== 'type') dcUnknown();
        const kind = Object.keys(DC_KINDS).find((k) => DC_KINDS[k].type.toLowerCase() === String(x.name).toLowerCase());
        if (kind && spec.kinds && !spec.kinds.includes(kind)) dcFail(h, 'Коллекция не может содержать элементы данного типа');
        return dcNode(kind || dcUnknown(), list);
      };
      const at = (x) => { const i = place(x); if (i < 0 || i >= items.length) dcFail(h, 'Значение индекса выходит за границы диапазона'); return i; };
      switch (l) {
        case 'количество': case 'count': return h.num(items.length);
        case 'получить': case 'get': return dcWrap(h, items[at(args[0])]);
        case 'индекс': case 'indexof': return h.num(place(args[0]));
        case 'найти': case 'find': {
          if (list.list === 'data') return dcFoundValue(h, list.up, args[0]);
          if (hStr(args[0]) == null || !['sets', 'params', 'variants', 'sources'].includes(list.list)) return null;
          if (items.some((x) => x.p.name.k !== 'str')) dcUnknown();
          const found = items.find((x) => x.p.name.v.toLowerCase() === args[0].v.toLowerCase());
          return found ? dcRec(h, found) : h.UNDEF;
        }
        case 'добавить': case 'add': { dcTouch(h, list); const x = make(args[0]); items.push(x); return x.kind ? dcRec(h, x) : h.UNDEF; }
        case 'вставить': case 'insert': { dcTouch(h, list); const i = place(args[0]); if (i < 0 || i > items.length) dcUnknown(); const x = make(args[1]); items.splice(i, 0, x); return x.kind ? dcRec(h, x) : h.UNDEF; }
        case 'удалить': case 'delete': { dcTouch(h, list); const i = place(args[0]); if (i >= 0 && i < items.length) items.splice(i, 1); return h.UNDEF; }
        case 'очистить': case 'clear': dcTouch(h, list); items.length = 0; return h.UNDEF;
        case 'сдвинуть': case 'move': { dcTouch(h, list); const i = at(args[0]), to = i + (args[1] && args[1].k === 'num' ? args[1].v : dcUnknown()); if (to < 0 || to >= items.length) dcUnknown(); items.splice(to, 0, ...items.splice(i, 1)); return h.UNDEF; }
        default: return null;
      }
    });
    if (r === null && /^(добавить|add|вставить|insert|удалить|delete|сдвинуть|move)$/.test(l)) rec.dc.box.lost = true;
    return r;
  },
};

// ---------- the scheme and the settings in XML ----------
const DC_CMP = { Equal: 'Равно', NotEqual: 'НеРавно', Greater: 'Больше', GreaterOrEqual: 'БольшеИлиРавно', Less: 'Меньше', LessOrEqual: 'МеньшеИлиРавно', InList: 'ВСписке', NotInList: 'НеВСписке', Contains: 'Содержит', NotContains: 'НеСодержит',
  InHierarchy: 'ВИерархии', NotInHierarchy: 'НеВИерархии', InListByHierarchy: 'ВСпискеПоИерархии', NotInListByHierarchy: 'НеВСпискеПоИерархии', Filled: 'Заполнено', NotFilled: 'НеЗаполнено', BeginsWith: 'НачинаетсяС', NotBeginsWith: 'НеНачинаетсяС', Like: 'Подобно', NotLike: 'НеПодобно' };
export class DcXml {
  constructor(nodes, root) { this.nodes = nodes; this.root = root; }
  kids(i) { const out = []; for (let j = i + 1; j < this.nodes[i].end; j++) if (this.nodes[j].t === 'start') { out.push(j); j = this.nodes[j].end; } return out; }
  kid(i, name) { return this.kids(i).find((k) => this.nodes[k].local === name); }
  text(i) { if (i === undefined) return ''; let s = ''; for (let j = i + 1; j < this.nodes[i].end; j++) { if (this.nodes[j].t === 'start') { j = this.nodes[j].end; continue; } if (this.nodes[j].value != null) s += this.nodes[j].value; } return s; }
  attr(i, name) { const a = this.nodes[i].attrs.find((x) => x.local === name && x.ns); return a ? a.value : null; }
  // What a prefix stands for at a node.
  space(i, prefix) { for (let j = i; j >= 0; j--) { if (this.nodes[j].t !== 'start' || this.nodes[j].end < i) continue; const a = this.nodes[j].attrs.find((q) => q.name === 'xmlns:' + prefix); if (a) return a.value; } return ''; }
  type(i) { const t = this.attr(i, 'type'); return t ? t.replace(/^.*:/, '') : ''; }
  // v8:LocalStringType: the Russian text, else the first.
  words(i) {
    if (i === undefined) return DC_STR;
    if (this.type(i) !== 'LocalStringType' && this.kid(i, 'item') === undefined) return { k: 'str', v: this.text(i) };
    const items = this.kids(i);
    const own = items.find((x) => this.text(this.kid(x, 'lang')) === 'ru') ?? items[0];
    return own === undefined ? DC_STR : { k: 'str', v: this.text(this.kid(own, 'content')) };
  }
  value(h, i) {
    if (i === undefined || this.attr(i, 'nil') === 'true') return DC_UNDEF;
    const t = this.text(i);
    switch (this.type(i)) {
      case 'string': return { k: 'str', v: t };
      case 'decimal': return t.replace(/\D/g, '').length > 15 ? { k: 'unknown', text: t } : { k: 'num', v: Number(t) };
      case 'boolean': return { k: 'bool', v: t === 'true' };
      case 'dateTime': return { k: 'date', v: t.replace(/\D/g, '').slice(0, 14).padEnd(14, '0') };
      case 'Field': return dcField(t);
      case 'Parameter': return dcParameter(t);
      case 'LocalStringType': return this.words(i);
      case 'StandardPeriod': { const at = (name) => { const s = this.text(this.kid(i, name)); return s ? { k: 'date', v: s.replace(/\D/g, '').slice(0, 14) } : undefined; }, kind = this.text(this.kid(i, 'variant')); return h.newPeriod ? h.newPeriod(kind && kind !== 'Custom' ? [DC_ENUM('ВариантСтандартногоПериода.' + kind)] : [at('startDate'), at('endDate')]) : { k: 'unknown', text: t }; }
      case 'ValueListType': {
        const items = this.kids(i).filter((k) => this.nodes[k].local === 'item').map((k) => { const v = this.kid(k, 'value'); return [this.value(h, v), this.words(this.kid(k, 'presentation')).v, this.text(this.kid(k, 'checkState')) === '1']; });
        return h.valueList && items.every(([v]) => v.k !== 'unknown') ? h.valueList(items) : { k: 'unknown', text: 'список значений' };
      }
      case 'StandardBeginningDate': { const s = this.text(this.kid(i, 'date')), kind = this.text(this.kid(i, 'variant')); return h.newStart ? h.newStart([kind && kind !== 'Custom' ? DC_ENUM('ВариантСтандартнойДатыНачала.' + kind) : s ? { k: 'date', v: s.replace(/\D/g, '').slice(0, 14) } : undefined]) : { k: 'unknown', text: t }; }
      case 'DesignTimeValue': return /^[\p{L}\d_]+\.[\p{L}\d_]+\.[\p{L}\d_]+$/u.test(t) ? { k: 'mdenum', text: t } : { k: 'unknown', text: t };
      default: return { k: 'unknown', text: 'значение настройки компоновки' };
    }
  }
}
/** The value of an appearance or an output parameter as it is written: colours, fonts and lines too. */
export function dcXmlPlain(x, v) {
  const plain = (name) => { const a = x.nodes[v].attrs.find((n) => n.local === name); return a ? a.value : undefined; };
  switch (x.type(v)) {
    case 'Font': return { font: true, ref: plain('ref'), name: plain('faceName'), size: Number(plain('height')) || 0, b: plain('bold') === 'true', i: plain('italic') === 'true', u: plain('underline') === 'true', x: plain('strikeout') === 'true' };
    // A picture of the library or of the configuration, or its own bytes.
    case 'Picture': { const ref = plain('ref'), data = x.text(v).trim(); return { picture: true, ref: ref ? 'v8ui:' + ref.replace(/^\w+:/, '') : '', data }; }
    case 'Line': return { line: x.text(x.kid(v, 'style')) || 'Solid', w: Number(plain('width') ?? 1) };
    case 'decimal': return Number(x.text(v));
    case 'boolean': return x.text(v) === 'true';
    case 'LocalStringType': return x.words(v).v;
    case 'Field': return { field: x.text(v) };
    // The parameters of charts: a scale, the lines of levels, the colours of series.
    case 'ChartScale': { const at = x.kid(v, 'titleText'), said = at === undefined ? null : x.kids(at).find((k) => x.text(x.kid(k, 'lang')) === '#'); return { scale: true, show: x.text(x.kid(v, 'showTitle')) || '', title: said === undefined ? '' : said === null ? null : x.text(x.kid(said, 'content')) }; }
    case 'ChartReferenceLines': return { levels: x.kids(v).filter((k) => x.nodes[k].local === 'referenceLine').map((k) => { const at = x.kid(k, 'value'), t = x.kid(k, 'labelText'); return { value: at === undefined ? null : dcXmlPlain(x, at), t: t === undefined ? '' : String(x.words(t).v || ''), color: x.text(x.kid(k, 'color')) || '' }; }) };
    case 'ChartColorPaletteDescription': { const own = x.kid(v, 'customPalette'); return { palette: x.text(x.kid(v, 'colorPalette')) || 'Auto', colors: own === undefined ? [] : x.kids(own).map((k) => x.text(k)) }; }
    case 'Color': { const t = x.text(v), own = /^(\w+):(.+)$/.exec(t), uri = own && !/^(web|style|win|sys)$/.test(own[1]) ? x.space(v, own[1]) : ''; return /\/ui\/style$/.test(uri) ? 'style:' + own[2] : /\/colors\/web$/.test(uri) ? 'web:' + own[2] : /\/colors\/windows$/.test(uri) ? 'win:' + own[2] : t; }
    default: return x.text(v);
  }
}
/** The type a scheme gives a field: { types, length, digits, fraction, positive, date }; null — none. */
export function dcXmlType(x, i) {
  if (i === undefined) return null;
  const types = x.kids(i).filter((k) => /^Type(Set)?$/.test(x.nodes[k].local)).map((k) => x.text(k).replace(/^\w+:/, ''));
  const q = (name, part) => { const k = x.kid(i, name); return k === undefined ? '' : x.text(x.kid(k, part)); };
  return { types, length: Number(q('StringQualifiers', 'Length')) || 0, digits: Number(q('NumberQualifiers', 'Digits')) || 0, fraction: Number(q('NumberQualifiers', 'FractionDigits')) || 0, positive: q('NumberQualifiers', 'AllowedSign') === 'Nonnegative', date: q('DateQualifiers', 'DateFractions') };
}
// The parameters of an output or of an appearance; the sides of a border nest under it, those of a kind of charts under it.
function dcReadValues(h, x, i, list) {
  if (i === undefined) return;
  for (const j of x.kids(i)) {
    if (x.nodes[j].local !== 'item') continue;
    const name = x.text(x.kid(j, 'parameter')), at = x.kid(j, 'value'), v = dcAdd(list, 'value'), type = DC_OUT_TYPES[name];
    Object.assign(v.p, { use: dcFlag(x, j, 'use', DC_TRUE), param: dcParameter(name), value: x.value(h, at) });
    if (at !== undefined && x.attr(at, 'nil') !== 'true') {
      if (type && v.p.value.k === 'unknown') v.p.value = DC_ENUM(type + '.' + (DC_WORDS[type].ru.get(x.text(at)) || '?'));
      v.p.value = { ...v.p.value, plain: dcXmlPlain(x, at) };
    }
    if (name === 'СтильГраницы' || name === 'ТипДиаграммы') dcReadValues(h, x, j, list);
  }
}
function dcFlag(x, i, name, own) { const k = x.kid(i, name); return k === undefined ? own : x.text(k) === 'true' ? DC_TRUE : DC_FALSE; }
const dcText = (x, i, name) => ({ k: 'str', v: x.text(x.kid(i, name)) });
function dcAdd(list, kind) { const n = dcNode(kind, list); list.items.push(n); return n; }
// A field the user has made: an expression, or a value for each of the filters.
function dcReadUser(h, x, j, list) {
  const type = x.type(j), text = (at, ...names) => { for (const n of names) { const k = x.kid(at, n); if (k !== undefined) return x.words(k).v || x.text(k); } return ''; };
  if (type !== 'UserFieldExpression' && type !== 'UserFieldCase') { list.box.unsure = `пользовательское поле «${type}»`; return; }
  const n = dcAdd(list, type === 'UserFieldCase' ? 'userCase' : 'userExpr');
  Object.assign(n.p, { path: dcText(x, j, 'dataPath'), title: { k: 'str', v: text(j, 'lwsTitle', 'title') } });
  if (type === 'UserFieldExpression') { n.p.detail = dcText(x, j, 'detailExpression'); n.p.total = dcText(x, j, 'totalExpression'); return; }
  const cases = x.kid(j, 'cases');
  if (cases !== undefined) for (const k of x.kids(cases)) {
    if (x.nodes[k].local !== 'item') continue;
    const c = dcAdd(n.p.cases.p.items, 'userOne'), f = x.kid(k, 'filter'), v = x.kid(k, 'value');
    c.p.use = dcFlag(x, k, 'use', DC_TRUE);
    if (f !== undefined) for (const q of x.kids(f)) if (x.nodes[q].local === 'item') dcReadFilter(h, x, q, c.p.filter.p.items);
    if (v !== undefined) c.p.value = x.value(h, v);
    c.p.shown = { k: 'str', v: text(k, 'lwsPresentationValue', 'presentationValue', 'lwsPresentation', 'presentation') };
  }
}
/** Those fields as the sheet takes them: [{ path, title, detail, total } | { path, title, cases }]. */
export const dcUserFields = (settings) => (settings.p.user ? settings.p.user.p.items.items.map((n, i) => ({ path: n.p.path.v || 'ПользовательскиеПоля.Поле' + (i + 1), title: n.p.title.v || '', ...(n.kind === 'userCase' ? { cases: n.p.cases.p.items.items.filter(dcUsed).map((c) => ({ filter: c.p.filter.p.items.items, value: c.p.value, shown: c.p.shown.v || '' })) } : { detail: n.p.detail.v || '', total: n.p.total.v || '' }) })) : []);
export const dcReadUserFields = (h, x, i) => { const s = dcNode('settings'); for (const j of x.kids(i)) if (x.nodes[j].local === 'item') dcReadUser(h, x, j, s.p.user.p.items); return dcUserFields(s); };
const DC_XML_OK = /^(name|use|field|orderType|groupType|periodAdditionType|periodAdditionBegin|periodAdditionEnd|left|right|comparisonType|presentation|viewMode|userSettingID|userSettingPresentation|item|groupItems|order|selection|filter|conditionalAppearance|outputParameters|dataParameters|title|lwsTitle|(items|rows|columns|series|points)(ViewMode|UserSettingID|UserSettingPresentation)|userFields|id|objectID|settings|additionalProperties|state|application|column|row|point|series|placement)$/;
function dcReadSettings(h, x, i, n) {
  for (const k of x.kids(i)) {
    const name = x.nodes[k].local;
    if (!DC_XML_OK.test(name)) { n.box.unsure = `настройка «${name}»`; continue; }
    const items = () => x.kids(k).filter((j) => x.nodes[j].local === 'item');
    if (name === 'userFields' && n.p.user) for (const j of items()) dcReadUser(h, x, j, n.p.user.p.items);
    else if (name === 'selection' && n.p.selection) for (const j of items()) dcReadSelected(h, x, j, n.p.selection.p.items);
    else if (name === 'filter' && n.p.filter) for (const j of items()) dcReadFilter(h, x, j, n.p.filter.p.items);
    else if (name === 'order' && n.p.order) for (const j of items()) {
      if (x.type(j) === 'OrderItemAuto') { dcAdd(n.p.order.p.items, 'orderAuto').p.use = dcFlag(x, j, 'use', DC_TRUE); continue; }
      const o = dcAdd(n.p.order.p.items, 'orderItem');
      Object.assign(o.p, { use: dcFlag(x, j, 'use', DC_TRUE), field: dcField(x.text(x.kid(j, 'field'))), dir: DC_ENUM('НаправлениеСортировкиКомпоновкиДанных.' + (x.text(x.kid(j, 'orderType')) === 'Desc' ? 'Убыв' : 'Возр')) });
    } else if (name === 'dataParameters' && n.p.data) for (const j of items()) {
      const v = dcAdd(n.p.data.p.items, 'value'), at = x.kid(j, 'value');
      Object.assign(v.p, { use: dcFlag(x, j, 'use', DC_TRUE), param: dcParameter(x.text(x.kid(j, 'parameter'))), value: x.value(h, at) });
    } else if (name === 'outputParameters' && n.p.output) dcReadValues(h, x, k, n.p.output.p.items);
    else if (name === 'conditionalAppearance' && n.p.look) for (const j of items()) {
      const c = dcAdd(n.p.look.p.items, 'lookItem'), fields = x.kid(j, 'selection'), filter = x.kid(j, 'filter'), list = (at) => (at === undefined ? [] : x.kids(at).filter((q) => x.nodes[q].local === 'item'));
      c.p.use = dcFlag(x, j, 'use', DC_TRUE);
      for (const f of list(fields)) Object.assign(dcAdd(c.p.fields.p.items, 'lookField').p, { use: dcFlag(x, f, 'use', DC_TRUE), field: dcField(x.text(x.kid(f, 'field'))) });
      for (const f of list(filter)) dcReadFilter(h, x, f, c.p.filter.p.items);
      dcReadValues(h, x, x.kid(j, 'appearance'), c.p.look.p.items);
      for (const q of x.kids(j)) if (c.p[x.nodes[q].local] && /^useIn/.test(x.nodes[q].local) && x.text(q) === 'DontUse') c.p[x.nodes[q].local] = DC_ENUM('ИспользованиеУсловногоОформленияКомпоновкиДанных.НеИспользовать');
    } else if (name === 'groupItems' && n.p.fields) for (const j of items()) {
      if (x.type(j) === 'GroupItemAuto') { dcAdd(n.p.fields.p.items, 'groupAuto'); continue; }
      const g = dcAdd(n.p.fields.p.items, 'groupField'), type = x.text(x.kid(j, 'groupType')), add = x.text(x.kid(j, 'periodAdditionType'));
      Object.assign(g.p, { use: dcFlag(x, j, 'use', DC_TRUE), field: dcField(x.text(x.kid(j, 'field'))) });
      if (type && type !== 'Items') g.p.kind = DC_ENUM('ТипГруппировкиКомпоновкиДанных.' + (type === 'Hierarchy' ? 'Иерархия' : 'ТолькоИерархия'));
      if (add && add !== 'None') g.p.add = DC_ENUM('ТипДополненияПериодаКомпоновкиДанных.' + (DC_PERIOD_ADDS[add] || dcUnknown('дополнение периодов')));
      for (const [k, tag] of [['from', 'periodAdditionBegin'], ['to', 'periodAdditionEnd']]) { const at = x.kid(j, tag), v = at === undefined ? null : dcXmlEdge(x, h, at); if (v) g.p[k] = v; }
    } else if (name === 'item' && n.p.structure) {
      const type = x.type(k), kind = { '': 'group', StructureItemNestedObject: 'nested', StructureItemGroup: 'group', StructureItemTable: 'table', StructureItemChart: 'chart' }[type];
      if (!kind) { n.box.unsure = `элемент структуры «${type}»`; continue; }
      dcReadSettings(h, x, k, dcAdd(n.p.structure, kind));
    } else if (n.kind === 'nested' && name === 'objectID') n.p.id = { k: 'str', v: x.text(k) };
    else if (n.kind === 'nested' && name === 'settings') dcReadSettings(h, x, k, n.p.settings);
    else if (name === 'name' && n.p.name) n.p.name = { k: 'str', v: x.text(k) };
    else if (name === 'use' && n.p.use) n.p.use = x.text(k) === 'true' ? DC_TRUE : DC_FALSE;
    else if (['column', 'row', 'point', 'series'].includes(name)) { const list = n.p[{ column: 'columns', row: 'rows', point: 'points', series: 'series' }[name]]; if (list) dcReadSettings(h, x, k, dcAdd(list, 'group')); }
  }
}
function dcReadSelected(h, x, j, list) {
  const type = x.type(j);
  if (type === 'SelectedItemAuto') { dcAdd(list, 'selectedAuto').p.use = dcFlag(x, j, 'use', DC_TRUE); return; }
  if (type === 'SelectedItemFolder') {
    const g = dcAdd(list, 'selectedGroup');
    const place = x.text(x.kid(j, 'placement')), of = x.text(x.kid(j, 'field'));
    if (of) g.of = of;
    Object.assign(g.p, { use: dcFlag(x, j, 'use', DC_TRUE), title: x.words(x.kid(j, 'lwsTitle') ?? x.kid(j, 'title')), placement: DC_ENUM('РасположениеПоляКомпоновкиДанных.' + (DC_WORDS['РасположениеПоляКомпоновкиДанных'].ru.get(place) || 'Авто')) });
    for (const k of x.kids(j)) if (x.nodes[k].local === 'item') dcReadSelected(h, x, k, g.p.items);
    return;
  }
  const s = dcAdd(list, 'selected');
  Object.assign(s.p, { use: dcFlag(x, j, 'use', DC_TRUE), field: dcField(x.text(x.kid(j, 'field'))), title: x.words(x.kid(j, 'lwsTitle') ?? x.kid(j, 'title')) });
}
export function dcReadFilter(h, x, j, list) {
  if (x.type(j) === 'FilterItemGroup') {
    const g = dcAdd(list, 'filterGroup');
    g.p.use = dcFlag(x, j, 'use', DC_TRUE);
    g.p.text = x.words(x.kid(j, 'presentation'));
    g.p.op = DC_ENUM('ТипГруппыЭлементовОтбораКомпоновкиДанных.' + ({ OrGroup: 'ГруппаИли', NotGroup: 'ГруппаНе' }[x.text(x.kid(j, 'groupType'))] || 'ГруппаИ'));
    for (const k of x.kids(j)) if (x.nodes[k].local === 'item') dcReadFilter(h, x, k, g.p.items);
    return;
  }
  const f = dcAdd(list, 'filterItem'), rights = x.kids(j).filter((k) => x.nodes[k].local === 'right');
  Object.assign(f.p, { use: dcFlag(x, j, 'use', DC_TRUE), text: x.words(x.kid(j, 'presentation')), left: x.value(h, x.kid(j, 'left')), op: DC_ENUM('ВидСравненияКомпоновкиДанных.' + (DC_CMP[x.text(x.kid(j, 'comparisonType'))] || 'Равно')),
    right: rights.length > 1 ? h.valueList(rights.map((k) => [x.value(h, k), DC_STR, DC_FALSE])) : x.value(h, rights[0]) });
}
function dcReadSet(h, x, i, list) {
  const kind = { DataSetQuery: 'setQuery', DataSetObject: 'setObject', DataSetUnion: 'setUnion' }[x.type(i)];
  if (!kind) { list.box.unsure = 'вид набора данных'; return; }
  const n = dcAdd(list, kind);
  n.p.name = dcText(x, i, 'name');
  if (n.p.source) n.p.source = dcText(x, i, 'dataSource');
  if (kind === 'setQuery') { n.p.query = dcText(x, i, 'query'); n.p.auto = dcFlag(x, i, 'autoFillFields', DC_TRUE); }
  if (kind === 'setObject') n.p.object = dcText(x, i, 'objectName');
  for (const k of x.kids(i)) {
    const name = x.nodes[k].local;
    if (name === 'item') dcReadSet(h, x, k, n.p.sets);
    if (name !== 'field' || x.type(k) !== 'DataSetFieldField') { if (name === 'field' && x.type(k) === 'DataSetFieldNestedDataSet') (n.nested ||= []).push(x.text(x.kid(k, 'dataPath'))); else if (name === 'field' && x.type(k) === 'DataSetFieldFolder') (n.folders ||= []).push([x.text(x.kid(k, 'dataPath')), x.words(x.kid(k, 'title')).v]); continue; }
    const f = dcAdd(n.p.fields, 'field');
    Object.assign(f.p, { field: dcText(x, k, 'field'), path: dcText(x, k, 'dataPath'), title: x.words(x.kid(k, 'title')) });
    const role = x.kid(k, 'role');
    if (role !== undefined) f.role = dcRoleOf((n) => x.text(x.kid(role, n)));
    dcReadOwn(h, x, k, f);
  }
}
// What a field of the scheme says of its look: the type, the appearance, an expression shown in its place.
// The values a parameter or a field may have, with the words for them.
const dcAvail = (h, x, k) => x.kids(k).filter((q) => x.nodes[q].local === 'availableValue').map((q) => ({ value: x.value(h, x.kid(q, 'value')), text: x.words(x.kid(q, 'presentation')).v }));
function dcReadOwn(h, x, k, f) {
  const avail = dcAvail(h, x, k); if (avail.length) f.avail = avail;
  f.vt = dcXmlType(x, x.kid(k, 'valueType'));
  dcReadValues(h, x, x.kid(k, 'appearance'), f.p.look.p.items);
  f.pres = x.text(x.kid(k, 'presentationExpression')).trim();
  for (const q of x.kids(k)) if (x.nodes[q].local === 'orderExpression') Object.assign(dcAdd(f.p.orders, 'orderExpr').p, { expr: dcText(x, q, 'expression'), dir: DC_ENUM('НаправлениеСортировкиКомпоновкиДанных.' + (x.text(x.kid(q, 'orderType')) === 'Desc' ? 'Убыв' : 'Возр')), auto: dcFlag(x, q, 'autoOrder', DC_FALSE) });
}
function dcReadSchema(h, x, i) {
  const s = dcNode('schema');
  s.p.variants.items = [];
  for (const k of x.kids(i)) {
    const name = x.nodes[k].local;
    if (name === 'dataSource') dcAdd(s.p.sources, 'source').p.name = dcText(x, k, 'name');
    else if (name === 'dataSet') dcReadSet(h, x, k, s.p.sets);
    else if (name === 'dataSetLink') { const n = dcAdd(s.p.links, 'link'); Object.assign(n.p, { from: dcText(x, k, 'sourceDataSet'), to: dcText(x, k, 'destinationDataSet'), fromExpr: dcText(x, k, 'sourceExpression'), toExpr: dcText(x, k, 'destinationExpression') }); if (x.kid(k, 'parameter') !== undefined || x.kid(k, 'startExpression') !== undefined) s.box.unsure = true; }
    else if (name === 'calculatedField') { const n = dcAdd(s.p.calcs, 'calc'); Object.assign(n.p, { path: dcText(x, k, 'dataPath'), expr: dcText(x, k, 'expression'), title: x.words(x.kid(k, 'title')) }); dcReadOwn(h, x, k, n); }
    else if (name === 'totalField') { const n = dcAdd(s.p.totals, 'total'); Object.assign(n.p, { path: dcText(x, k, 'dataPath'), expr: dcText(x, k, 'expression') }); for (const g of x.kids(k)) if (x.nodes[g].local === 'group') n.p.groups.items.push({ k: 'str', v: x.text(g) }); }
    else if (name === 'parameter') { const n = dcAdd(s.p.params, 'param'); n.avail = dcAvail(h, x, k); n.vt = dcXmlType(x, x.kid(k, 'valueType')); Object.assign(n.p, { name: dcText(x, k, 'name'), title: x.words(x.kid(k, 'title')), value: x.value(h, x.kid(k, 'value')), restricted: dcFlag(x, k, 'useRestriction', DC_FALSE), expr: dcText(x, k, 'expression'), use: DC_ENUM('ИспользованиеПараметраКомпоновкиДанных.' + (x.text(x.kid(k, 'use')) === 'Always' ? 'Всегда' : 'Авто')) }); }
    else if (name === 'settingsVariant') { const n = dcAdd(s.p.variants, 'variant'); n.p.name = dcText(x, k, 'name'); n.p.title = x.words(x.kid(k, 'presentation')); const at = x.kid(k, 'settings'); if (at !== undefined) dcReadSettings(h, x, at, n.p.settings); }
    else if (name === 'nestedSchema') { const n = dcAdd(s.p.nested, 'nestedSchema'), at = x.kid(k, 'schema'), own = x.kid(k, 'settings'); Object.assign(n.p, { name: dcText(x, k, 'name'), title: x.words(x.kid(k, 'title')) }); if (at !== undefined) { const inner = dcReadSchema(h, x, at); n.p.schema = Object.assign(inner, { up: n }); if (inner.box.unsure) s.box.unsure = inner.box.unsure; } if (own !== undefined) dcReadSettings(h, x, own, n.p.settings); }
    else if (/^(template|groupTemplate|totalFieldsTemplate|groupHeaderTemplate|fieldTemplate)$/.test(name)) s.templates ||= dcReadTemplates(x, i);
    else if (name !== 'defaultSettings') s.box.unsure = `раздел схемы «${name}»`;
  }
  if (s.p.variants.items.length) s.p.settings = s.p.variants.items[0].p.settings;
  return s;
}
// The appearance of an element: { parameter: value }; colours, fonts and lines as they are written.
export function shLook(x, i) {
  const out = {};
  if (i === undefined) return out;
  for (const k of x.kids(i)) {
    if (x.nodes[k].local !== 'item') continue;
    const name = x.text(x.kid(k, 'parameter')), v = x.kid(k, 'value');
    // Borders of the sides nest under СтильГраницы; each is on or off by itself.
    if (name === 'СтильГраницы') for (const s of x.kids(k)) if (x.nodes[s].local === 'item' && x.text(x.kid(s, 'use')) !== 'false') { const side = x.kid(s, 'value'); if (side !== undefined) out[x.text(x.kid(s, 'parameter'))] = dcXmlPlain(x, side); }
    if (x.text(x.kid(k, 'use')) === 'false' || !name || v === undefined || x.attr(v, 'nil') === 'true') continue;
    out[name] = dcXmlPlain(x, v);
  }
  return out;
}
// ---------- the templates of fields and groups ----------
/** { fields: field → template, groups: [{ name, by, type, head, tpl }], cross }; a template is { nil } or { rows: [[{ items, look }]], params }, odd — what of it is not followed. */
export function dcReadTemplates(x, i) {
  const list = new Map(), out = { fields: new Map(), groups: [], cross: [] };
  const cellOf = (c, t) => {
    const at = x.kid(c, 'appearance'), look = shLook(x, at), items = [];
    if (at !== undefined) for (const k of x.kids(at)) if (x.type(x.kid(k, 'value')) === 'Parameter') { const name = x.text(x.kid(k, 'parameter')); if (name !== 'Расшифровка') t.odd = 'параметр оформления'; }
    delete look['Расшифровка']; delete look['Формат'];
    for (const k of x.kids(c)) if (x.nodes[k].local === 'item') {
      const v = x.kid(k, 'value'), own = shLook(x, x.kid(k, 'appearance'));
      if (Object.keys(own).some((n) => n !== 'Формат')) t.odd = 'оформление части ячейки';
      items.push(v === undefined ? { text: '' } : x.type(v) === 'Parameter' ? { param: x.text(v).toLowerCase(), format: String(own['Формат'] || '') } : { text: x.words(v).v });
    }
    return { items, look };
  };
  for (const k of x.kids(i)) if (x.nodes[k].local === 'template') {
    const t = { rows: [], params: new Map() }, area = x.kid(k, 'template');
    if (area === undefined || x.attr(area, 'nil') === 'true') t.nil = true;
    else for (const r of x.kids(area)) { const cells = x.kids(r).filter((c) => x.nodes[c].local === 'tableCell').map((c) => cellOf(c, t)); if (!cells.length) t.odd = 'строка без ячеек'; t.rows.push(cells); }
    for (const p of x.kids(k)) if (x.nodes[p].local === 'parameter' && x.kid(p, 'expression') !== undefined) t.params.set(x.text(x.kid(p, 'name')).toLowerCase(), x.text(x.kid(p, 'expression')));
    // Of two with one name the first counts (checked in 1C 8.5.4).
    { const l = x.text(x.kid(k, 'name')).toLowerCase(); if (!list.has(l)) list.set(l, t); }
  }
  for (const k of x.kids(i)) {
    const kind = x.nodes[k].local, tpl = /Template$/.test(kind) ? list.get(x.text(x.kid(k, 'template')).toLowerCase()) : null;
    if (!tpl) continue;
    if (kind === 'fieldTemplate') { const l = x.text(x.kid(k, 'field')).toLowerCase(); if (!out.fields.has(l)) out.fields.set(l, tpl); }
    else if (kind === 'totalFieldsTemplate') out.cross.push({ tpl, sides: [1, 2].map((n) => ({ name: x.text(x.kid(k, 'groupName' + n)).toLowerCase(), by: x.kids(k).filter((q) => x.nodes[q].local === 'groupField' + n).map((q) => x.text(q).toLowerCase()), type: x.text(x.kid(k, 'templateType' + n)) })) });
    else out.groups.push({ name: x.text(x.kid(k, 'groupName')).toLowerCase(), by: x.kids(k).filter((q) => x.nodes[q].local === 'groupField').map((q) => x.text(q).toLowerCase()), type: x.text(x.kid(k, 'templateType')), head: kind === 'groupHeaderTemplate', tpl });
  }
  return out;
}
const dcTemplateOf = (g, name, by) => !!(g.name || g.by.length) && (!g.name || g.name === String(name || '').toLowerCase()) && (!g.by.length || (g.by.length === by.length && by.every((b) => g.by.includes(b))));
/** The template of the resources where a row and a column of a table meet; a side: { name, by, all } — all is its overall totals. */
export function dcCrossTemplate(templates, row, column) {
  const fits = (s, e) => dcTemplateOf(s, e.name, e.by) && (e.all ? /^Overall/.test(s.type) : s.type === 'Header');
  const own = templates ? templates.cross.find((c) => !c.tpl.nil && (fits(c.sides[0], row) && fits(c.sides[1], column) || fits(c.sides[1], row) && fits(c.sides[0], column))) : null;
  return own ? own.tpl : null;
}
/** The templates of a group: row, foot, over and under (the overall totals), head; none is undefined. The one bound by the name goes first. */
export function dcTemplatesOf(templates, name, by) {
  if (!templates) return {};
  const same = (g) => dcTemplateOf(g, name, by);
  const own = templates.groups.filter(same), of = (type, head) => { const list = own.filter((g) => g.type === type && g.head === head); return (list.find((g) => g.name) || list[0] || {}).tpl; };
  return { row: of('Header', false), foot: of('Footer', false), over: of('OverallHeader', false), under: of('OverallFooter', false), head: of('Header', true), odd: own.some((g) => g.head && g.type !== 'Header' && !/^Hierarchical/.test(g.type)) };
}
const dcTplNames = (h, t) => (t ? [...t.params.values()].filter((e) => e.trim()).flatMap((e) => [...dcNames(dcParse(h, e))]).filter((x) => !/^(ПараметрыДанных|DataParameters)\./i.test(x)) : []);
/** A scheme of a template's text. */
export function dcsOfXml(h, text) {
  const nodes = xmlNodes(String(text).replace(/^\uFEFF/, '')), i = nodes.findIndex((n) => n.t === 'start');
  return i < 0 || nodes[i].local !== 'DataCompositionSchema' ? null : dcRec(h, dcReadSchema(h, new DcXml(nodes, i), i));
}
/** СериализаторXDTO.ПрочитатьXML(Чтение, Тип("СхемаКомпоновкиДанных" | "НастройкиКомпоновкиДанных")). */
export function dcsOfReader(h, reader, type) {
  const st = xmlReaderAt(h, reader), x = st && new DcXml(st.nodes, st.pos);
  let out = null;
  if (x && /^СхемаКомпоновкиДанных$/i.test(type) && x.nodes[st.pos].local === 'DataCompositionSchema') out = dcRec(h, dcReadSchema(h, x, st.pos));
  if (x && /^НастройкиКомпоновкиДанных$/i.test(type) && /^settings$/i.test(x.nodes[st.pos].local)) { const n = dcNode('settings'); dcReadSettings(h, x, st.pos, n); out = dcRec(h, n); }
  // The settings of charts are of types of their own.
  if (x && /^(ChartScale|ChartReferenceLines|ChartColorPaletteDescription|AutoSeriesSeparation)$/.test(x.type(st.pos))) out = { k: 'unknown', text: 'настройка диаграммы', plain: dcXmlPlain(x, st.pos) };
  if (st && (out || type)) xmlReaderPass(h, reader, st, out);
  return out;
}

// ---------- expressions ----------
export const dcNull = (v) => !v || v.k === 'null' || v.k === 'undef';
const dcTrim = (s) => s.replace(/\s+$/, '');
export const dcKey = (v) => (v.k === 'num' ? 'n' + (v.d !== undefined ? v.d + ':' + v.s : v.v) : v.k === 'str' ? 's' + dcTrim(v.v).toLowerCase() : v.k === 'date' ? 'd' + v.v : v.k === 'bool' ? 'b' + v.v : v.k === 'mdenum' ? 'r' + canonRef(v.text).toLowerCase() : v.k === 'dctype' ? 't' + v.name.toLowerCase() : v.k === 'enum' && v.field === undefined ? 'e' + v.text.toLowerCase() : dcNull(v) ? '-' : v.k === 'rec' && v.uuid ? 'u' + v.uuid : dcUnknown());
export function dcCompare(h, a, b) {
  const rank = { undef: 0, null: 0, bool: 1, num: 2, date: 3, str: 4 };
  if (!(a.k in rank) || !(b.k in rank)) dcUnknown();
  return dcNull(a) && dcNull(b) ? 0 : rank[a.k] !== rank[b.k] ? dcUnknown() : h.compare(a, a.k === 'str' ? { k: 'str', v: b.v } : b);
}
// ---------- periods added to a group ----------
export const DC_PERIOD_ADDS = { Second: 'Секунда', Minute: 'Минута', Hour: 'Час', Day: 'День', Week: 'Неделя', TenDays: 'Декада', Month: 'Месяц', Quarter: 'Квартал', HalfYear: 'Полугодие', Year: 'Год' };
// The end of the addition: a date, a field (a parameter of the data) or a kind of periods; null — not given.
export function dcXmlEdge(x, h, at) {
  const type = x.type(at), t = x.text(at);
  if (!t || /^0001-01-01/.test(t)) return null;
  if (type === 'Field') return dcField(t);
  if (type === 'DataCompositionPeriodAdditionType') return DC_ENUM('ТипДополненияПериодаКомпоновкиДанных.' + (DC_PERIOD_ADDS[t] || dcUnknown('дополнение периодов')));
  return x.value(h, at);
}
const dcDay = (v) => { const t = String(v).padEnd(14, '0').slice(0, 14); return [t.slice(0, 4), t.slice(4, 6), t.slice(6, 8), t.slice(8, 10), t.slice(10, 12), t.slice(12, 14)].map(Number); };
const dcStamp = (...a) => { const d = new Date(Date.UTC(2000, a[1] || 0, a[2] ?? 1, a[3] || 0, a[4] || 0, a[5] || 0)); d.setUTCFullYear(d.getUTCFullYear() - 2000 + a[0]); return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()].map((n, i) => String(n).padStart(i ? 2 : 4, '0')).join(''); };
/** The start of the period of a date, `n` periods on: value and result are the text of a date. */
export function dcPeriodFrom(value, kind, n = 0) {
  const [y, m, d, hh, mi, s] = dcDay(value), day = (k) => new Date(Date.UTC(2000 + (y % 400), m - 1, d)).getUTCDay() || 7;
  switch (kind) {
    case 'Секунда': return dcStamp(y, m - 1, d, hh, mi, s + n);
    case 'Минута': return dcStamp(y, m - 1, d, hh, mi + n);
    case 'Час': return dcStamp(y, m - 1, d, hh + n);
    case 'День': return dcStamp(y, m - 1, d + n);
    case 'Неделя': return dcStamp(y, m - 1, d - day() + 1 + n * 7);
    case 'Декада': { const at = (m - 1) * 3 + Math.min(2, Math.floor((d - 1) / 10)) + n; return dcStamp(y, Math.floor(at / 3), (((at % 3) + 3) % 3) * 10 + 1); }
    case 'Месяц': return dcStamp(y, m - 1 + n);
    case 'Квартал': return dcStamp(y, Math.floor((m - 1) / 3) * 3 + n * 3);
    case 'Полугодие': return dcStamp(y, Math.floor((m - 1) / 6) * 6 + n * 6);
    case 'Год': return dcStamp(y + n, 0);
    default: return dcUnknown('дополнение периодов');
  }
}
/** The dates 1C puts among those of a group: from its first date (or the given one) to the last, a period each. */
export function dcPeriodDates(dates, kind, from, to) {
  const have = dates.filter((v) => v && v.k === 'date' && !/^0001/.test(v.v)).map((v) => v.v.padEnd(14, '0')).sort(), first = have[0], last = have[have.length - 1];
  const word = (v) => !!v && typeof v === 'string' && !/^\d/.test(v), lo = word(from) ? first && dcPeriodFrom(first, from) : from || (first && dcPeriodFrom(first, kind)), hi = word(to) ? last && dcPeriodFrom(last, to, 1) : to || last;
  if (!lo || !hi) return [];
  const seen = new Set(have), out = [], past = word(to);
  for (let at = lo, i = 0; past ? at < hi : at <= hi; at = dcPeriodFrom(lo, kind, ++i)) { if (!seen.has(at)) out.push(at); if (i > 100000) dcUnknown('дополнение периодов: больше 100 000'); }
  return out;
}
// ---------- parents of references ----------
const DC_WITH_PARENTS = /^(справочник|планвидовхарактеристик|плансчетов|catalog|chartofcharacteristictypes|chartofaccounts)\.[^.]+\./i;
/** An attribute of a reference as the database keeps it; null — not known. */
// What the composition itself gives a date: ДатаПлатежа.ДатыНачала.НачалоМесяца.
const DC_DATE_STARTS = { минуты: 'mi', minute: 'mi', часа: 'h', hour: 'h', дня: 'd', day: 'd', недели: 'w', week: 'w', декады: 'dd', tendays: 'dd', месяца: 'm', month: 'm', квартала: 'q', quarter: 'q', полугодия: 'hy', halfyear: 'hy', года: 'y', year: 'y' };
function dcDateAttr(v, path) {
  const own = /^(?:(?:датыначала|begindates|beginofdates)(?:\.|$))?(?:(?:начало|beginof)(\p{L}+))?$/u.exec(path.toLowerCase());
  if (!own) return dcUnknown(`часть даты «${path}» в поле компоновки`);
  return !own[1] ? v : dcPeriodStart(v.v, DC_DATE_STARTS[own[1]] || dcUnknown(`часть даты «${path}» в поле компоновки`));
}
export function dcAttrOf(h, v, path) {
  if (v && v.k === 'date') return dcDateAttr(v, path);
  if (!v || v.k !== 'mdenum' || /^(перечисление|enum)\./i.test(v.text)) return null;
  if (/\.(ПустаяСсылка|EmptyRef)$/i.test(v.text)) return { k: 'null' };
  const key = v.text + '|' + path.toLowerCase(), known = (h.dcAttrs ||= new Map());
  if (!known.has(key) && h.refField) { const own = h.refField(v, path); if (own) known.set(key, own); }
  if (!known.has(key)) {
    const r = h.runQuery(h.str('ВЫБРАТЬ Т.' + path + ' КАК А ИЗ ' + v.text.split('.').slice(0, 2).join('.') + ' КАК Т ГДЕ Т.Ссылка = &С'), h.structOf([[h.str('С'), v]], false));
    known.set(key, r && r.k === 'rec' && r.result ? (r.result.length ? r.result[0].get('а') : { k: 'null' }) : null);
  }
  return known.get(key);
}
/** The parent of a reference as the database keeps it; null — it has none. */
export function dcParentOf(h, v) {
  if (!v || v.k !== 'mdenum' || !DC_WITH_PARENTS.test(v.text) || /\.(ПустаяСсылка|EmptyRef)$/i.test(v.text)) return null;
  const type = v.text.split('.').slice(0, 2).join('.'), known = (h.dcParents ||= new Map());
  if (known.has(v.text)) return known.get(v.text);
  let up = null;
  if (h.hierarchical(type) !== false) {
    const r = h.runQuery(h.str('ВЫБРАТЬ Т.Родитель КАК Р ИЗ ' + type + ' КАК Т ГДЕ Т.Ссылка = &С'), h.structOf([[h.str('С'), v]], false));
    if (!r || r.k !== 'rec' || !r.result) dcUnknown(`родитель ссылки «${v.text}»`);
    const own = r.result.length ? r.result[0].get('р') : null;
    up = own && own.k === 'mdenum' && !/\.(ПустаяСсылка|EmptyRef)$/i.test(own.text) ? own : null;
  }
  known.set(v.text, up);
  return up;
}
// Whether a value is one of those or lies under one of them; all values lie under the empty reference.
function dcUnder(h, v, over) {
  if (over.some((o) => o.k === 'mdenum' && /\.(ПустаяСсылка|EmptyRef)$/i.test(o.text))) return true;
  const keys = new Set(over.map(dcKey));
  for (let at = v, i = 0; at && i < 1000; at = dcParentOf(h, at), i++) if (keys.has(dcKey(at))) return true;
  return false;
}
/** The order of records: no value goes before any other. */
export const dcOrder = (h, a, b) => (dcNull(a) || dcNull(b) ? dcNull(b) - dcNull(a) : dcCompare(h, a, b));
// References called the same go by their identifiers, in the order of the bytes a base keeps them in.
const dcById = (a, b) => { const key = (v) => { const m = /\.([\da-f]{8})-([\da-f]{4})-([\da-f]{4})-([\da-f]{4})-([\da-f]{12})$/i.exec(v.text); return m ? (m[4] + m[5] + m[3] + m[2] + m[1]).toLowerCase() : ''; }, x = key(a), y = key(b); return !x || !y || x === y ? 0 : x < y ? -1 : 1; };
const dcKindOf = (v) => (v.k !== 'mdenum' ? '' : /^(перечисление|enum)\./i.test(v.text) ? 'enum' : /^(документ|document)\./i.test(v.text) ? 'document' : 'ref');
/** The same with references: by their words, numbers and dates before them, texts after; documents by their dates, values of an enumeration by their places in it. */
export const dcRefOrder = (h, a, b, words) => {
  const kind = dcKindOf(a);
  if (kind && kind === dcKindOf(b) && kind !== 'ref') {
    const empty = (v) => /\.(ПустаяСсылка|EmptyRef)$/i.test(v.text);
    if (empty(a) || empty(b)) return empty(b) - empty(a);
    if (dcKey(a) === dcKey(b)) return 0;
    if (kind === 'document') { const x = dcAttrOf(h, a, 'Дата'), y = dcAttrOf(h, b, 'Дата'); return x && y && x.k === 'date' && y.k === 'date' ? h.compare(x, y) || h.compare(h.str(words(a)), h.str(words(b))) || dcById(a, b) : dcUnknown('порядок документов'); }
    const x = h.enumPlace && h.enumPlace(a.text), y = h.enumPlace && h.enumPlace(b.text);
    if (x >= 0 && y >= 0 && a.text.split('.')[1].toLowerCase() === b.text.split('.')[1].toLowerCase()) return x - y;
  }
  // Values of different enumerations, a document beside a catalog: by their words.
  if (kind && dcKindOf(b) && (kind !== 'ref' || dcKindOf(b) !== 'ref')) return h.compare(h.str(words(a)), h.str(words(b)));
  const ref = (v) => dcKindOf(v) === 'ref'; if (!ref(a) && !ref(b)) return dcOrder(h, a, b); if (ref(a) && ref(b)) return h.compare(h.str(words(a)), h.str(words(b))) || dcById(a, b); return ref(a) ? (b.k === 'str' ? -1 : 1) : a.k === 'str' ? 1 : -1;
};
const dcSame = (a, b) => dcKey(a) === dcKey(b);
export function dcParse(h, text) {
  const core = h.sdbl();
  if (!core) dcUnknown();
  try {
    const q = core.parseSdbl('ВЫБРАТЬ ' + dcQueryText(text) + ' КАК Ф_').queries;
    const e = q.length === 1 && q[0].fields.length === 1 && !q[0].from ? q[0].fields[0].expression : null;
    return e && typeof e === 'object' && !(q[0].extensions || []).length && !q[0].distinct && q[0].top === undefined ? dcMarkCalls(h, e) : dcUnknown();
  } catch (e) { if (e instanceof DcUnknown) throw e; return dcUnknown(); }
}
export const dcNames = (e, out = new Set()) => { const walk = (x) => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) { x.forEach(walk); return; } if (x.type === 'Identifier') out.add(x.name); else if (x.type === 'CompoundIdentifier') out.add(x.parts.join('.')); else for (const [k, v] of Object.entries(x)) if (k !== 'type') walk(v); }; walk(e); return out; };
// The functions of the composition language that are not computed here.
const DC_FUNCTIONS = new Set('групповаяобработка groupprocessing данныеактуальны dataisrelevant времяактуальностиданных datarelevancetime копиябазыданных databasecopy получитьнавигационнуюссылку geturl представление presentation'.split(' '));
const DC_PERIOD_WORDS = { 'год': 'y', year: 'y', 'квартал': 'q', quarter: 'q', 'месяц': 'm', month: 'm', 'день': 'd', day: 'd', 'час': 'h', hour: 'h', 'минута': 'mi', minute: 'mi', 'секунда': 's', second: 's', 'неделя': 'w', week: 'w', 'декада': 'dd', tendays: 'dd', 'полугодие': 'hy', halfyear: 'hy' };
const dcDate = (v) => Date.UTC(+v.v.slice(0, 4), +v.v.slice(4, 6) - 1, +v.v.slice(6, 8), +v.v.slice(8, 10), +v.v.slice(10, 12), +v.v.slice(12, 14));
const dcOfDate = (ms) => { const t = new Date(ms); if (!(t.getUTCFullYear() >= 100 && t.getUTCFullYear() < 4000)) dcUnknown(); return { k: 'date', v: t.toISOString().replace(/\D/g, '').slice(0, 14) }; };
const dcDayOfYear = (v) => Math.round((dcDate({ v: v.v.slice(0, 8) + '000000' }) - Date.UTC(+v.v.slice(0, 4), 0, 1)) / 864e5) + 1;
// The first second of the period a date is in; w is one of DC_PERIOD_WORDS.
function dcPeriodStart(v, w) {
  const month = (n) => ({ k: 'date', v: v.slice(0, 4) + String(n).padStart(2, '0') + '01000000' }), m = +v.slice(4, 6), day = { k: 'date', v: v.slice(0, 8) + '000000' };
  if (w === 'q') return month(Math.floor((m - 1) / 3) * 3 + 1);
  if (w === 'hy') return month(m < 7 ? 1 : 7);
  if (w === 'dd') return { k: 'date', v: v.slice(0, 6) + (+v.slice(6, 8) < 11 ? '01' : +v.slice(6, 8) < 21 ? '11' : '21') + '000000' };
  if (w === 'w') return dcOfDate(dcDate(day) - (new Date(dcDate(day)).getUTCDay() + 6) % 7 * 864e5);
  const cut = { y: 4, m: 6, d: 8, h: 10, mi: 12, s: 14 }[w];
  return { k: 'date', v: v.slice(0, cut) + '00000101000000'.slice(cut) };
}
function dcCall(h, e, ctx) {
  const name = e.name.toLowerCase(), arg = (i) => (e.args[i] ? dcEval(h, e.args[i], ctx) : dcUnknown());
  const word = (i) => { const x = e.args[i]; const w = x && x.type === 'Identifier' ? x.name : x && x.type === 'Literal' && x.valueType === 'string' ? x.value : x && x.name; return DC_PERIOD_WORDS[String(w || '').toLowerCase()] || dcUnknown(); };
  const date = (i) => { const v = arg(i); return v.k === 'date' ? v : dcUnknown(); };
  const more = dcMoreCalls(h, e, ctx);
  if (more !== undefined) return more;
  switch (name) {
    case 'естьnull': case 'isnull': { const v = arg(0); return dcNull(v) ? arg(1) : v; }
    case 'год': case 'year': return h.num(+date(0).v.slice(0, 4));
    case 'месяц': case 'month': return h.num(+date(0).v.slice(4, 6));
    case 'день': case 'day': return h.num(+date(0).v.slice(6, 8));
    case 'квартал': case 'quarter': return h.num(Math.ceil(+date(0).v.slice(4, 6) / 3));
    case 'час': case 'hour': return h.num(+date(0).v.slice(8, 10));
    case 'минута': case 'minute': return h.num(+date(0).v.slice(10, 12));
    case 'секунда': case 'second': return h.num(+date(0).v.slice(12, 14));
    case 'деньнедели': case 'weekday': return h.num((new Date(dcDate(date(0))).getUTCDay() + 6) % 7 + 1);
    case 'деньгода': case 'dayofyear': return h.num(dcDayOfYear(date(0)));
    case 'неделя': case 'week': {
      // From the week of the 1st of January.
      const v = date(0), n = dcDayOfYear(v), day = (new Date(dcDate(v)).getUTCDay() + 6) % 7, first = ((day - (n - 1)) % 7 + 7) % 7, week = Math.floor((n - 1 + first) / 7) + 1;
      return h.num(week);
    }
    case 'представлениепериода': case 'periodpresentation': { const a = date(0), b = date(1); return e.args.length === 2 ? h.str(bi_periodPresentation(a.v, b.v)) : dcUnknown('формат представления периода'); }
    case 'датавремя': case 'datetime': { const n = e.args.map((_, i) => { const v = arg(i); return v.k === 'num' ? v.v : dcUnknown(); }); return dcOfDate(Date.UTC(n[0], n[1] - 1, n[2], n[3] || 0, n[4] || 0, n[5] || 0)); }
    case 'началопериода': case 'beginofperiod': case 'конецпериода': case 'endofperiod': {
      const v = date(0).v, w = word(1), from = dcPeriodStart(v, w);
      return /^(началопериода|beginofperiod)$/.test(name) ? from : dcOfDate(dcDate(dcPeriodStart(dcOfDate(dcDate(from) + { mi: 6e4, h: 36e5, d: 864e5, w: 7 * 864e5, dd: 15 * 864e5, m: 31 * 864e5, q: 92 * 864e5, hy: 184 * 864e5, y: 366 * 864e5 }[w] || dcUnknown()).v, w)) - 1000);
    }
    case 'добавитькдате': case 'dateadd': {
      const v = date(0), w = word(1), n = arg(2);
      if (n.k !== 'num' || !Number.isInteger(n.v)) dcUnknown();
      const step = { s: 1000, mi: 60000, h: 3600000, d: 86400000, w: 7 * 86400000 }[w];
      if (step) return dcOfDate(dcDate(v) + n.v * step);
      const t = new Date(dcDate(v)), day = t.getUTCDate(), months = n.v * ({ m: 1, q: 3, hy: 6, y: 12 }[w] || dcUnknown());
      // The last day of a shorter month.
      t.setUTCDate(1); t.setUTCMonth(t.getUTCMonth() + months);
      t.setUTCDate(Math.min(day, new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()));
      return dcOfDate(t.getTime());
    }
    case 'разностьдат': case 'datediff': {
      const a = date(0), b = date(1), w = word(2);
      if (w === 'd') return h.num(Math.round((dcDate({ v: b.v.slice(0, 8) + '000000' }) - dcDate({ v: a.v.slice(0, 8) + '000000' })) / 86400000));
      const m = (+b.v.slice(0, 4) - +a.v.slice(0, 4)) * 12 + +b.v.slice(4, 6) - +a.v.slice(4, 6);
      const part = { h: 36e5, mi: 6e4, s: 1000 }[w];
      if (part) return h.num(Math.floor(dcDate(b) / part) - Math.floor(dcDate(a) / part));
      return w === 'm' ? h.num(m) : w === 'y' ? h.num(+b.v.slice(0, 4) - +a.v.slice(0, 4)) : w === 'q' ? h.num((+b.v.slice(0, 4) - +a.v.slice(0, 4)) * 4 + Math.ceil(+b.v.slice(4, 6) / 3) - Math.ceil(+a.v.slice(4, 6) / 3)) : dcUnknown();
    }
    case 'формат': case 'format': { const f = arg(1), t = f.k === 'str' ? h.format(arg(0), f.v) : null; return t == null ? dcUnknown() : h.str(t); }
    case 'строка': case 'string': { const t = h.text(arg(0)); return t == null ? dcUnknown() : h.str(t); }
    case 'вычислить': case 'eval': { const t = arg(0); return e.args.length === 1 && t.k === 'str' ? dcEval(h, dcParse(h, t.v), ctx) : dcUnknown(); }
    case 'значениезаполнено': case 'valueisfilled': return h.bool ? h.bool(dcFilled(arg(0))) : { k: 'bool', v: dcFilled(arg(0)) };
    case 'текущаядата': case 'currentdate': case 'текущаядатасеанса': case 'currentsessiondate': { const v = e.args.length ? null : h.today(); return v && v.k === 'date' ? v : dcUnknown('текущая дата'); }
    default: return DC_FUNCTIONS.has(name) || name.includes('.') ? dcUnknown(`функция «${e.name}» в выражении`) : dcFail(h, `Синтаксическая ошибка "${e.name}"`);
  }
}
// ctx: { row, group, all, field(row, path), param(name) }.
export function dcEval(h, e, ctx) {
  const N = { k: 'null' };
  const truth = (v) => (v.k === 'bool' ? v.v : dcNull(v) ? null : dcUnknown());
  switch (e.type) {
    case 'Literal': return e.valueType === 'string' ? h.str(String(e.value)) : e.valueType === 'number' ? (/^\d{1,15}(\.\d+)?$/.test(e.raw ?? String(e.value)) ? h.number(String(e.raw ?? e.value)) : dcUnknown()) : e.valueType === 'boolean' ? h.bool(!!e.value) : e.valueType === 'null' ? N : dcUnknown();
    case 'Parameter': return ctx.param(e.name);
    // here — what a place of the output shows of a field, outside the aggregates.
    case 'Identifier': case 'CompoundIdentifier': if (ctx.here && !ctx.row) return ctx.here(e.name || e.parts.join('.')); 
      // Of a group, outside its aggregates, — that of the first record.
      { const row = ctx.row || (ctx.group ? ctx.group[0] || null : dcUnknown()); const v = row ? ctx.field(row, e.name || e.parts.join('.')) : N; return v && v.spoiled ? dcSpoil(v.v) : v; }
    // An empty reference, a value of an enumeration, a predefined item; a system enumeration has two parts.
    case 'DcValue': return e.text.split('.').length === 2 ? { k: 'enum', text: e.text } : { k: 'mdenum', text: e.text };
    // &Период.ДатаНачала; of a reference — its attribute.
    case 'MemberAccess': {
      const v = dcEval(h, e.expression, ctx);
      if (dcNull(v)) return N;
      const own = v.k === 'mdenum' || v.k === 'date' ? dcAttrOf(h, v, e.member) : h.member(v, e.member);
      return !own || own.k === 'unknown' || own.k === 'lazy' ? dcUnknown(`свойство «${e.member}» в выражении`) : own;
    }
    case 'Aggregate': {
      // An aggregate over a record alone is over that record.
      const rows = ctx.group || (ctx.row ? [ctx.row] : dcUnknown());
      if (e.expression.type === 'Identifier' && e.expression.name === '*') dcUnknown();
      if (dcNests(e.expression)) dcFail(h, 'Использование вложенных агрегатных функций не допускается');
      // An aggregate over a list is over its elements.
      const list = dcGivesList(e.expression) ? dcEval(h, e.expression, ctx) : null;
      if (list && list.k === 'dcrows' && e.aggregateType === 'Count' && !e.distinct) return h.num(1);
      if (list && (list.k !== 'array' || list.conds.some(Boolean))) dcUnknown();
      const kept = !list && ctx.balance && ctx.group && /Identifier$/.test(e.expression.type) ? ctx.balance(e.expression.name || e.expression.parts.join('.'), rows) : null;
      let values = (list ? list.items.map((x) => h.force(x)) : kept || rows.map((r) => dcEval(h, e.expression, { ...ctx, row: r, group: null, at: null, across: null, here: null }))).filter((v) => !dcNull(v));
      if (e.distinct) { const seen = new Set(); values = values.filter((v) => !seen.has(dcKey(v)) && seen.add(dcKey(v))); }
      if (e.aggregateType === 'Count') return h.num(values.length);
      if (!values.length) return N;
      if (e.aggregateType === 'Sum' || e.aggregateType === 'Avg') {
        const sum = values.reduce((s, v) => (v.k === 'num' ? decOp('+', s, v) : dcUnknown()), h.num(0));
        return e.aggregateType === 'Sum' ? sum : decOp('/', sum, h.num(values.length));
      }
      if (e.aggregateType !== 'Min' && e.aggregateType !== 'Max') dcUnknown();
      return values.reduce((m, v) => ((e.aggregateType === 'Min' ? dcCompare(h, v, m) < 0 : dcCompare(h, v, m) > 0) ? v : m));
    }
    case 'CaseWhen': { for (const c of e.cases) if (truth(dcEval(h, c.when, ctx)) === true) return dcEval(h, c.then, ctx); return e.else ? dcEval(h, e.else, ctx) : N; }
    case 'UnaryOp': {
      const v = dcEval(h, e.operand, ctx);
      if (e.operator === 'NOT') { const t = truth(v); return t === null ? N : h.bool(!t); }
      return dcNull(v) ? N : v.k !== 'num' ? dcUnknown() : e.operator === '-' ? decOp('-', h.num(0), v) : v;
    }
    case 'Between': { const v = dcEval(h, e.expression, ctx), a = dcEval(h, e.from, ctx), b = dcEval(h, e.to, ctx); if ([v, a, b].some(dcNull)) dcUnknown(); const t = dcCompare(h, v, a) >= 0 && dcCompare(h, v, b) <= 0; return h.bool(e.not ? !t : t); }
    case 'In': {
      if (e.inHierarchy || !Array.isArray(e.values)) dcUnknown();
      const v = dcEval(h, e.expression, ctx), list = e.values.flatMap((x) => { const y = dcEval(h, x, ctx); return dcListed(h, y) || [y]; });
      const t = list.some((x) => dcSame(x, v));
      return h.bool(e.not ? !t : t);
    }
    // words — how a sheet writes a value: only a template of the scheme has it.
    case 'FunctionCall': return dcCall(h, e, ctx);
    case 'Like': return dcLike(h, e, ctx);
    case 'BinaryOp': {
      const op = e.operator;
      if (op === 'AND' || op === 'OR') {
        const a = truth(dcEval(h, e.left, ctx));
        if (a !== null && a === (op === 'OR')) return h.bool(a);
        const b = truth(dcEval(h, e.right, ctx));
        return b !== null && b === (op === 'OR') ? h.bool(b) : a === null || b === null ? N : h.bool(op === 'AND');
      }
      const a = dcEval(h, e.left, ctx);
      if (op === 'IS NULL' || op === 'IS NOT NULL') return h.bool(dcNull(a) === (op === 'IS NULL'));
      const b = dcEval(h, e.right, ctx);
      if (dcNull(a) || dcNull(b)) return /^[=<>!]/.test(op) && (a.k === 'undef' || b.k === 'undef') ? dcUnknown() : N;
      switch (op) {
        case '=': return h.bool(dcSame(a, b));
        case '<>': case '!=': return h.bool(!dcSame(a, b));
        case '<': return h.bool(dcCompare(h, a, b) < 0);
        case '>': return h.bool(dcCompare(h, a, b) > 0);
        case '<=': return h.bool(dcCompare(h, a, b) <= 0);
        case '>=': return h.bool(dcCompare(h, a, b) >= 0);
        case '%': return a.k === 'num' && b.k === 'num' && Number.isSafeInteger(a.v) && Number.isSafeInteger(b.v) && a.v >= 0 && b.v > 0 ? h.num(a.v % b.v) : dcUnknown('остаток от деления');
        case '+': case '-': case '*': case '/':
          if (op === '+' && a.k === 'str' && b.k === 'str') return h.str(a.v + b.v);
          if (a.k !== 'num' || b.k !== 'num') dcUnknown();
          return op === '/' && Number(b.v) === 0 ? dcSpoil('Деление на 0') : decOp(op, a, b) || dcUnknown();
        default: return dcUnknown();
      }
    }
    default: return dcUnknown();
  }
}
const dcListed = (h, v) => (v.k === 'array' ? (v.conds.some(Boolean) ? dcUnknown() : v.items.map((x) => h.force(v.valueList ? x.map.get('значение').value : x))) : null);

// ---------- the composition ----------
const dcUsed = (n) => n.p.use.v !== false;
const dcTail = (v) => String((v && v.text) || '').replace(/^.*\./, '');
// The fields of the scheme, its parameters and the source rows' names.
function dcModel(h, schema, settings) {
  const s = dcOpen(schema).p;
  dcOpen(settings);
  if (schema.box.unsure || settings.box.unsure) dcUnknown(schema.box.unsure || settings.box.unsure);
  const fields = new Map(), sets = [];
  // A field one set has not in its query is that of the set which has it.
  const put = (path, x) => { const l = path.toLowerCase(), was = fields.get(l); if (x.gone && was && !was.gone) return; const { gone, ...rest } = was || {}; fields.set(l, { path, title: '', ...rest, ...x, ...(rest.title && x.expr === undefined ? { title: rest.title } : {}) }); };
  // A data set: its columns by the names of its fields. The fields of a union are those of its sets by their paths, a field of its own renames one.
  const load = (set) => {
    const own = { node: set, columns: new Map() };
    const field = (path, x) => (set.up && set.up.up && set.up.up.kind === 'setUnion' ? own.inner.set(path.toLowerCase(), { path, title: '', ...own.inner.get(path.toLowerCase()), ...x }) : put(path, { set: own, ...x }));
    own.inner = new Map();
    if (set.kind === 'setUnion') {
      own.parts = set.p.sets.items.map(load);
      const named = new Map(set.p.fields.items.map((f) => [f.p.field.v.toLowerCase(), f]));
      for (const part of own.parts) for (const [l, x] of part.inner) {
        const f = named.get(l), path = f ? f.p.path.v || f.p.field.v : x.path, was = own.columns.has(l);
        own.columns.set(l, path);
        field(path, { field: x.path, ...(x.gone ? { gone: x.gone } : {}), title: (f && f.p.title.v) || (was && (fields.get(path.toLowerCase()) || own.inner.get(path.toLowerCase()) || {}).title) || x.title });
      }
      return own;
    }
    if (set.kind === 'setQuery') { own.query = dcQuery(h, set.p.query.v); if (set.p.auto.v) for (const c of own.query.columns) { field(c, { field: c }); own.columns.set(c.toLowerCase(), c); } }
    for (const f of set.p.fields.items) {
      const path = f.p.path.v || f.p.field.v;
      for (const x of [f.p.path, f.p.field]) if (x.k !== 'str') dcUnknown();
      if (own.query && !own.query.columns.some((c) => c.toLowerCase() === f.p.field.v.toLowerCase())) { if (!own.query.hidden.has(f.p.field.v.toLowerCase())) field(path, { gone: `поле «${path}», которого нет в запросе` }); continue; }
      field(path, { field: f.p.field.v, title: f.p.title.k === 'str' ? f.p.title.v || (own.query && path.toLowerCase() === f.p.field.v.toLowerCase() && own.query.titles.get(path.toLowerCase())) || dcFolderTitle(set.folders, path) : dcUnknown() });
      own.columns.set(f.p.field.v.toLowerCase(), path);
    }
    for (const path of set.nested || []) field(path, { gone: 'вложенный набор полей' });
    return own;
  };
  for (const set of s.sets.items) sets.push(load(set));
  // An expression not followed matters only where its field is used (dcGone).
  const parsed = (path, text) => { const r = dcWhy(() => dcParse(h, text)); return r.why ? { gone: `выражение поля «${path}»` } : { expr: r.value }; };
  for (const c of s.calcs.items) put(c.p.path.v, { ...parsed(c.p.path.v, c.p.expr.v), title: c.p.title.v });
  const totals = new Map();
  for (const t of s.totals.items) {
    const l = t.p.path.v.toLowerCase();
    if (!totals.has(l)) totals.set(l, []);
    const own = parsed(t.p.path.v, t.p.expr.v);
    dcDataParams(own.expr);
    totals.get(l).push({ ...own, expr: own.expr || { type: 'Unknown' }, groups: t.p.groups.items.map((g) => g.v.toLowerCase()) });
  }
  const items = new Map(settings.p.data.p.items.items.map((i) => [i.p.param.field.toLowerCase(), i]));
  const params = new Map(s.params.items.map((p) => [p.p.name.v.toLowerCase(), p])), values = new Map();
  // What the parameter is worth: undefined — it is not set.
  const param = (name) => {
    const l = name.toLowerCase();
    if (values.has(l)) return values.get(l);
    const p = params.get(l), own = items.get(l);
    let v;
    if (!p) { if (own) v = dcUsed(own) ? own.p.value : undefined; }
    else if (own && dcUsed(own)) v = own.p.value;
    // With no word of the settings the value of the scheme is taken only for one that is always used, restricted or computed (1C 8.5.4).
    else if (p.p.restricted.v || (!own && (p.p.expr.v || dcTail(p.p.use) === 'Всегда'))) v = p.p.expr.v ? dcEval(h, dcParse(h, p.p.expr.v), { param: need }) : p.p.value;
    else if (dcTail(p.p.use) === 'Всегда') v = own.p.value;
    if (v && (v.k === 'unknown' || v.k === 'lazy')) dcUnknown();
    // A standard date is the date it is now.
    if (v && v.k === 'rec' && v.type === 'СтандартнаяДатаНачала') v = h.member(v, 'Дата');
    values.set(l, v);
    return v;
  };
  const need = (name) => { const v = param(name); if (v === undefined) dcFail(h, `Не установлено значение параметра "${name}"`); return v; };
  for (const f of fields.values()) if (f.expr) for (const n of dcParamsOf(f.expr)) need(n);
  for (const t of totals.values()) for (const x of t) for (const n of dcParamsOf(x.expr)) need(n);
  return { fields, sets, totals, param, need, links: s.links.items };
}
const dcParamsOf = (e) => { const out = []; const walk = (x) => { if (!x || typeof x !== 'object') return; if (x.type === 'Parameter') out.push(x.name); else Object.values(x).forEach(walk); }; walk(e); return out; };
// The text of a query with its {…}: the columns of its result, the fields only a filter sees.
// The columns of the last select of a query that are dates with no time.
function dcDayColumns(h, ast, leaf = null) {
  const temp = new Map();
  const named = (f) => !f.expression ? '' : (f.alias || (f.expression.type === 'Identifier' ? f.expression.name : f.expression.type === 'CompoundIdentifier' ? f.expression.parts[f.expression.parts.length - 1] : '')).toLowerCase();
  const columns = (q) => {
    const from = new Map(), take = (s) => { const src = s.source, name = src && src.type === 'Table' ? src.name : ''; if (src) from.set((s.alias || name.split('.').pop()).toLowerCase(), src.type === 'Subquery' ? columns(src.query) : temp.get(name.toLowerCase()) || name); (s.joins || []).forEach(take); };
    (q.from || []).forEach(take);
    // The date of a document is one of them where it is an attribute of a reference.
    const standard = (name) => /^(дата|date)$/i.test(name), of = (src, field) => (src instanceof Set ? src.has(field.toLowerCase()) : leaf ? !!src && typeof src === 'string' && src.includes('.') && leaf(src, field) : !!src && !!h.dayField && h.dayField(src, field));
    const nothing = (e) => e.type === 'Literal' && e.valueType === 'null';
    const all = (list) => { const own = list.filter((e) => e && !nothing(e)); return own.length > 0 && own.every(day); };
    const day = (e) => {
      if (!e) return false;
      if (e.type === 'CompoundIdentifier') return e.parts.length > 2 && leaf && leaf.deep ? from.has(e.parts[0].toLowerCase()) : e.parts.length === 2 ? of(from.get(e.parts[0].toLowerCase()), e.parts[1]) : !leaf && e.parts.length > 2 && standard(e.parts[e.parts.length - 1]);
      if (e.type === 'Identifier') return [...from.values()].some((s) => of(s, e.name));
      if (e.type === 'Aggregate') return /^(Min|Max)$/.test(e.aggregateType) && day(e.expression);
      if (e.type === 'CaseWhen') return all([...e.cases.map((w) => w.then), e.else]);
      if (e.type === 'FunctionCall') { const n = e.name.toLowerCase(); if (leaf) return (n === 'естьnull' || n === 'isnull') && day(e.args[0]); return n === 'датавремя' || n === 'datetime' ? e.args.length <= 3 : n === 'естьnull' || n === 'isnull' ? all(e.args) : dcDayOnly(e); }
      return false;
    };
    const every = [q, ...(q.unions || []).map((u) => u.statement)], same = every.length > 1 ? every.map((s, i) => (i ? columnsList(s) : null)) : [];
    const own = (q.fields || []).map((f, i) => [named(f), !f.expression ? false : nothing(f.expression) ? null : day(f.expression), i]);
    return new Set(own.filter(([, d, i]) => { const rest = same.slice(1).map((l) => l[i]); return [d, ...rest].every((x) => x !== false) && [d, ...rest].some((x) => x === true); }).map(([n]) => n));
  };
  const columnsList = (q) => { const set = columns({ ...q, unions: [] }); return (q.fields || []).map((f) => (f.expression && f.expression.valueType === 'null' ? null : set.has(named(f)))); };
  let last = new Set();
  for (const q of ast.queries) { if (q.type !== 'Select') continue; last = columns(q); if (q.into) temp.set(String(q.into).toLowerCase(), last); }
  return last;
}
// A column called as the field it takes (Т.Номенклатура.Код КАК НоменклатураКод) has the title of that field in the metadata.
function dcColumnTitles(h, last) {
  const from = new Map(), out = new Map(), take = (s) => { const src = s.source; if (src && src.type === 'Table') from.set((s.alias || src.name.split('.').pop()).toLowerCase(), src.name); (s.joins || []).forEach(take); };
  (last.from || []).forEach(take);
  if (h.columnTitle) for (const f of last.fields) {
    const e = f.expression, table = e && e.type === 'CompoundIdentifier' && from.get(e.parts[0].toLowerCase()), name = e && e.parts ? e.parts.slice(1).join('') : '';
    if (!table || !table.includes('.') || (f.alias || name).toLowerCase() !== name.toLowerCase()) continue;
    const t = h.columnTitle(table, e.parts.slice(1));
    if (t) out.set(name.toLowerCase(), t);
  }
  return out;
}
// The fields the functional options turn off are not there: the settings go without them, a group left with none goes whole.
function dcWithoutOff(h, scheme, settings) {
  const core = h.sdbl && h.sdbl(), off = new Set(), on = new Set();
  if (!core || !h.fieldOff) return settings;
  const sets = (list, up) => { for (const s of list) {
    if (s.p.sets) { sets(s.p.sets.items, s); continue; }
    if (s.kind !== 'setQuery' || !s.p.query.v) continue;
    let gone = new Set(), types = null;
    try { const ast = core.parseSdbl(dcPlainText(dcBlocks(s.p.query.v.replace(/"(?:[^"]|"")*"|\/\/[^\n]*/g, (x) => (x[0] === '"' ? x : '')), new Map(), {}))); gone = dcDayColumns(h, ast, h.fieldOff); types = h.queryTypes ? h.queryTypes(core.formatSdbl(ast), new Map()) : null; } catch { continue; }
    const named = new Map((up ? up.p.fields.items : []).map((f) => [f.p.field.v.toLowerCase(), f.p.path.v || f.p.field.v]));
    for (const f of s.p.fields.items) { const own = f.p.path.v || f.p.field.v, l = (named.get(own.toLowerCase()) || own).toLowerCase(), td = types && types.get(f.p.field.v.toLowerCase()); (gone.has(f.p.field.v.toLowerCase()) || td && h.typesOff(td) ? off : on).add(l); }
  } };
  sets(scheme.p.sets.items, null);
  for (const l of on) off.delete(l);
  if (!off.size) return settings;
  const gone = (v) => { const p = v && v.field != null ? v.field.toLowerCase() : ''; return !!p && [...off].some((l) => p === l || p.startsWith(l + '.')); };
  const clean = (node) => {
    if (node.items) {
      node.items = node.items.filter((i) => {
        if (!i || !i.kind) return true;
        if (gone(i.p.field) || gone(i.p.left)) return false;
        const by = i.kind === 'group' ? i.p.fields.p.items.items : null, had = by && by.filter((g) => dcUsed(g)).length;
        clean(i);
        return !(had && !i.p.fields.p.items.items.filter((g) => dcUsed(g)).length);
      });
      return;
    }
    for (const x of Object.values(node.p || {})) if (x && (x.p || x.items) && x.up === node) clean(x);
  };
  clean(settings);
  return settings;
}
function dcQuery(h, given) {
  const core = h.sdbl(), text = given.replace(/"(?:[^"]|"")*"|\/\/[^\n]*/g, (x) => (x[0] === '"' ? x : ''));
  if (!core) dcUnknown();
  const hidden = new Map(), state = { choice: false }, parts = dcBlocks(text, hidden, state), out = dcPlainText(parts);
  let columns = [];
  let ast = null;
  try { ast = core.parseSdbl(out); } catch { dcUnknown('текст запроса набора данных'); }
  const last = ast.queries[ast.queries.length - 1];
  if (!last || last.type !== 'Select') dcUnknown('текст запроса набора данных');
  if (last.into || last.totals) dcUnknown('итоги в запросе набора данных');
  // A column with no name of its own is called by its field (Ссылка.Код is СсылкаКод), any other one Поле1, Поле2…
  let unnamed = 0;
  const from = new Set(), sources = (s) => { if (s && s.alias) from.add(s.alias.toLowerCase()); ((s && s.joins) || []).forEach(sources); };
  (last.from || []).forEach(sources);
  const called = (e) => { if (e && e.type === 'Identifier') return e.name === '*' ? dcUnknown('звёздочка в запросе набора данных') : e.name; if (!e || e.type !== 'CompoundIdentifier') return 'Поле' + ++unnamed; if (e.parts[e.parts.length - 1] === '*') dcUnknown('звёздочка в запросе набора данных'); return e.parts.slice(from.has(e.parts[0].toLowerCase()) ? 1 : e.parts.length - 1).join(''); };
  columns = qrFieldNames(last.fields.map((f) => ({ name: f.alias || called(f.expression), given: !!f.alias })));
  if (new Set(columns.map((c) => c.toLowerCase())).size !== columns.length) dcUnknown();
  const every = [last, ...(last.unions || []).map((u) => u.statement)];
  return { parts, columns, titles: dcColumnTitles(h, last), days: dcDayColumns(h, ast),  ownFields: dcDayColumns(h, ast, Object.assign(() => true, { deep: true })), hidden, choice: state.choice, core, grouped: every.some((s) => (s.groupBy && s.groupBy.length) || JSON.stringify(s.fields).includes('"Aggregate"')), distinct: every.some((s) => s.distinct), merged: (last.unions || []).some((u) => u.unionType !== 'UnionAll'), top: every.some((s) => s.top !== undefined) };
}
// Where the grouping, the order or the index of the statement at the end of a text begins; -1 — there is none.
function dcLate(text) {
  let t = text.replace(/"(?:[^"]|"")*"|\/\/[^\n]*/g, (x) => ' '.repeat(x.length)), depth = 0, out = '';
  for (let i = t.length - 1; i >= 0; i--) { const c = t[i]; if (c === ')') depth++; if (!depth && c === '(') { out = ' '.repeat(i + 1) + out; break; } out = (depth ? ' ' : c) + out; if (c === '(') depth--; }
  const from = Math.max(out.lastIndexOf(';'), ...[...out.matchAll(/(^|\s)(ВЫБРАТЬ|SELECT)(?=\s)/gi)].map((m) => m.index)), own = /(^|\s)(СГРУППИРОВАТЬ|GROUP|ИМЕЮЩИЕ|HAVING|УПОРЯДОЧИТЬ|ORDER|ИНДЕКСИРОВАТЬ|INDEX)\s/i.exec(out.slice(Math.max(from, 0)));
  return own ? Math.max(from, 0) + own.index : -1;
}
// What stands before the end of a text in the same brackets, without what is in brackets of its own.
function dcLevel(text) {
  const t = text.replace(/"(?:[^"]|"")*"|\/\/[^\n]*/g, ' ');
  let depth = 0, end = t.length, out = '';
  for (let i = t.length - 1; i >= 0; i--) { if (t[i] === ')') { if (!depth++) out = t.slice(i, end) + out; } else if (t[i] === '(') { if (!depth) return t.slice(i + 1, end) + out; if (!--depth) end = i + 1; } }
  return (depth ? '' : t.slice(0, end)) + out;
}
// What stands before the end of a text in the same brackets, after the last comma; flat — without the brackets inside it.
function dcLastPart(text) {
  const t = text.replace(/"(?:[^"]|"")*"|\/\/[^\n]*/g, (x) => '_'.repeat(x.length));
  let i = t.length - 1, depth = 0, flat = '';
  for (; i >= 0; i--) { const c = t[i]; if (c === ')') depth++; else if (c === '(') { if (!depth) break; depth--; } else if (!depth) { if (c === ',') break; flat = c + flat; } }
  return { text: text.slice(i + 1), flat };
}
const dcPlainText = (parts) => parts.map((p) => (p.text != null ? p.text : p.join ? ' ' + dcPlainText(p.join) + ' ' : ' ')).join('');
// A text cut by its {…}: what each of them is for; an optional join has parts of its own.
function dcBlocks(text, hidden, state) {
  const parts = [];
  let at = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') { const e = text.indexOf('"', i + 1); i = e < 0 ? text.length : e; continue; }
    if (text[i] === '/' && text[i + 1] === '/') { const e = text.indexOf('\n', i); i = e < 0 ? text.length : e; continue; }
    if (text[i] !== '{') continue;
    let depth = 1, j = i + 1;
    while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
    parts.push({ text: text.slice(at, i) }, { block: text.slice(i + 1, j - 1) });
    at = j; i = j - 1;
  }
  parts.push({ text: text.slice(at) });
  for (const p of parts) {
    if (p.text != null) continue;
    const b = p.block.trim(), where = /^(ГДЕ|WHERE)\s+([\s\S]*)$/i.exec(b);
    if (/^(ВЫБРАТЬ|SELECT|УПОРЯДОЧИТЬ|ORDER|СГРУППИРОВАТЬ|GROUP|ИТОГИ|TOTALS|ХАРАКТЕРИСТИКИ|CHARACTERISTICS)(?![\p{L}\d_])/iu.test(b)) { state.choice = true; continue; }
    if (where) {
      p.where = dcSplit(where[2]).map((c) => { const m = /^([\s\S]*?)\s+(?:КАК|AS)\s+([\p{L}_][\p{L}\d_]*)$/iu.exec(c); if (m) hidden.set(m[2].toLowerCase(), m[1]); const plain = !m && /^([\p{L}_][\p{L}\d_]*\.)+([\p{L}_][\p{L}\d_]*)(\.\*)?$/iu.test(c); return { text: m || plain || !dcTextParams(c).length ? null : c }; });
      continue;
    }
    // {(&Дата)} of a virtual table is the parameter when it is set; {(Склад).* КАК Склад, …} takes the conditions of the filter.
    const param = /^\(?\s*&([\p{L}_][\p{L}\d_]*)\s*\)?$/u.exec(b);
    if (param) p.given = param[1];
    else if (b[0] === '(' || !/^(ИЗ|FROM)\s/i.test(b) && !/(^|\s)(СОЕДИНЕНИЕ|JOIN)(\s|$)/i.test(b)) { p.terms = dcSplit(b).filter((c) => dcTextParams(c).length && !/\s(КАК|AS)\s+[\p{L}_][\p{L}\d_]*$/iu.test(c)); p.conds = dcSplit(b).map((c) => { const q = /^([\s\S]*?)(?:\s+(?:КАК|AS)\s+([\p{L}_][\p{L}\d_]*))?(?:\.\*)?\s*$/iu.exec(c.trim()); return (q[2] || q[1].replace(/\.\*$/, '').replace(/[()\s]/g, '').replace(/^.*\./, '')).toLowerCase(); }); }
    else if (/^((ЛЕВОЕ|ПРАВОЕ|ПОЛНОЕ|ВНУТРЕННЕЕ|LEFT|RIGHT|FULL|INNER)(\s+(ВНЕШНЕЕ|OUTER))?\s+)?(СОЕДИНЕНИЕ|JOIN)(\s|$)/i.test(b.replace(/^(\/\/[^\n]*\n\s*)+/, ''))) p.join = dcBlocks(b + '\n', hidden, state);
    else dcUnknown('необязательная часть {…} в запросе');
  }
  return parts;
}
// The list of a {ГДЕ …}: split by the commas outside brackets.
export const dcListParts = (text) => dcSplit(text);
function dcSplit(text) { const out = []; let depth = 0, from = 0; for (let i = 0; i < text.length; i++) { const c = text[i]; if (c === '"') { i = text.indexOf('"', i + 1); if (i < 0) break; } else if (c === '(' || c === '{') depth++; else if (c === ')' || c === '}') depth--; else if (c === ',' && !depth) { out.push(text.slice(from, i)); from = i + 1; } } out.push(text.slice(from)); return out.map((x) => x.trim()).filter(Boolean); }

const dcFilled = (v) => (dcNull(v) ? false : v.k === 'str' ? v.v.trim() !== '' : v.k === 'num' ? v.v !== 0 : v.k === 'date' ? v.v !== '00010101000000' : v.k === 'mdenum' ? !/\.(ПустаяСсылка|EmptyRef)$/i.test(v.text) : v.k === 'bool' ? true : dcUnknown());
// Where the condition of a filter goes: a test of a row, null values as 1C counts them.
export function dcFilterTest(h, items, value, mode = 'ГруппаИ') {
  const tests = items.filter(dcUsed).map((f) => {
    if (f.kind === 'filterGroup') return dcFilterTest(h, f.p.items.items, value, dcTail(f.p.op));
    const op = dcTail(f.p.op), side = (x) => (x && x.k === 'enum' && x.field != null ? (x.dcsParam ? dcUnknown() : (row) => value(row, x.field)) : () => x);
    if (!f.p.left || f.p.left.field == null) dcUnknown();
    const left = side(f.p.left), right = side(h.force(f.p.right));
    const wide = (v) => (v.k === 'str' ? dcTrim(v.v).toLowerCase() : dcUnknown());
    const list = (v) => dcListed(h, v) || (dcNull(v) ? [] : [v]);
    const order = (t) => (row) => { const a = left(row), b = right(row); if (a.k === 'null' || b.k === 'null') return false; if (dcNull(a) || dcNull(b)) dcUnknown(); return t(dcCompare(h, a, b)); };
    switch (op) {
      case 'Равно': return (row) => dcSame(left(row), right(row));
      case 'НеРавно': return (row) => !dcSame(left(row), right(row));
      case 'Больше': return order((c) => c > 0);
      case 'БольшеИлиРавно': return order((c) => c >= 0);
      case 'Меньше': return order((c) => c < 0);
      case 'МеньшеИлиРавно': return order((c) => c <= 0);
      case 'ВСписке': return (row) => { const v = left(row); return list(right(row)).some((x) => dcSame(x, v)); };
      case 'НеВСписке': return (row) => { const v = left(row); return !list(right(row)).some((x) => dcSame(x, v)); };
      case 'ВИерархии': case 'ВСпискеПоИерархии': return (row) => dcUnder(h, left(row), list(right(row)));
      case 'НеВИерархии': case 'НеВСпискеПоИерархии': return (row) => !dcUnder(h, left(row), list(right(row)));
      case 'Содержит': return (row) => wide(left(row)).includes(wide(right(row)));
      case 'НеСодержит': return (row) => !wide(left(row)).includes(wide(right(row)));
      case 'НачинаетсяС': return (row) => wide(left(row)).startsWith(wide(right(row)));
      case 'НеНачинаетсяС': return (row) => !wide(left(row)).startsWith(wide(right(row)));
      case 'Заполнено': return (row) => dcFilled(left(row));
      case 'НеЗаполнено': return (row) => !dcFilled(left(row));
      default: return dcUnknown(`вид сравнения «${op}»`);
    }
  });
  if (mode === 'ГруппаИли') return (row) => !tests.length || tests.some((t) => t(row));
  if (mode === 'ГруппаНе') return (row) => !tests.length || !tests.every((t) => t(row));
  return (row) => tests.every((t) => t(row));
}
export const dcFilterFields = (items) => items.filter(dcUsed).flatMap((f) => (f.kind === 'filterGroup' ? dcFilterFields(f.p.items.items) : [f.p.left, f.p.right].filter((x) => x && x.k === 'enum' && x.field != null).map((x) => x.field)));

// Whether the scheme has a field; an attribute of one (Контрагент.ИНН) is read of its value.
function dcExists(m, attributes = false) {
  const known = (path) => m.fields.has(path.toLowerCase());
  return (path) => {
    if (known(path)) { const f = m.fields.get(path.toLowerCase()), bad = f.gone || (m.totals.get(path.toLowerCase()) || []).map((t) => t.gone).find(Boolean); return bad ? dcUnknown(bad) : true; }
    if (/^(userfields|пользовательскиеполя)\./i.test(path)) dcUnknown('пользовательское поле');
    if (/^(системныеполя|systemfields|параметрыданных|dataparameters)\./i.test(path)) dcUnknown(`поле «${path}»`);
    if (!path.includes('.')) { if (m.sets.some((s) => s.query && s.query.choice)) dcUnknown(); return false; }
    let up = path;
    while (up.includes('.')) { up = up.slice(0, up.lastIndexOf('.')); if (known(up)) return attributes ? dcExists(m)(up) : dcUnknown(`реквизит через точку «${path}»`); }
    // «Справочник.Валюты.ПустаяСсылка»: a name of the configuration, not a field that is missing.
    return dcUnknown(`имя «${path}» в настройках или выражении`);
  };
}
// An attribute of a field (Контрагент.ИНН) as a field of the model: read of the value its field has. A name that is none of its type is not a field.
function dcAttrField(h, m, path) {
  const l = path.toLowerCase(), dot = path.lastIndexOf('.'), up = path.slice(0, dot);
  if (m.fields.has(l)) return !!dcExists(m)(path);
  if (dot < 1 || /^(системныеполя|systemfields|параметрыданных|dataparameters|userfields|пользовательскиеполя)\./i.test(path)) return dcExists(m)(path);
  if (!(m.fields.has(up.toLowerCase()) ? dcExists(m)(up) : up.includes('.') && dcAttrField(h, m, up))) return dcExists(m)(path);
  const owner = m.fields.get(up.toLowerCase()), name = path.slice(dot + 1), td = dcTypesOf(h, m, owner);
  if (!td || !h.attrTypes) return dcUnknown(`реквизит через точку «${path}»`);
  const own = h.attrTypes(td, name);
  if (own === null) return dcUnknown(`реквизит через точку «${path}»`);
  if (!own) return false;
  m.fields.set(l, { path: owner.path + '.' + own.name, title: dcNamed(owner) + '.' + own.title, attr: { owner: up.toLowerCase(), name: own.name }, td: own.td });
  return true;
}
// The types of a field: those of the column of its query, of an attribute — its own; null — not known.
export function dcTypesOf(h, m, f) {
  if (!f || f.expr) return null;
  if (f.attr) return f.td;
  const set = f.set;
  if (!set || !set.query || !h.queryTypes) return null;
  if (set.types === undefined) set.types = h.queryTypes(dcPlainText(set.query.parts), new Map(dcTextParams(dcPlainText(set.query.parts)).map((n) => [n, m.param(n)]).filter(([, v]) => v)));
  return (set.types && set.types.get(f.field.toLowerCase())) || null;
}
/** The fields of the data sets, those of a union after the ones of its sets. */
export const dcAllFields = (sets) => sets.flatMap((x) => [...(x.p.sets ? dcAllFields(x.p.sets.items) : []), ...x.p.fields.items]);
/** The expression a field is shown by. */
export const dcPresOf = (n) => { const own = n.extra && (n.extra.get('выражениепредставления') || n.extra.get('presentationexpression')); return own ? (own.k === 'str' ? own.v.trim() : dcUnknown('выражение представления поля')) : n.pres || ''; };
// The plan of a report put into a spreadsheet document: the settings as they are, the fields its rows need.
export function dcSheetPlan(h, schema, settings) {
  dcOpen(schema); dcOpen(settings);
  const m = dcModel(h, schema, settings), exists = dcExists(m, true), used = new Set(), resource = (l) => m.totals.has(l) || (user.has(l) && !!(user.get(l).cases || user.get(l).total));
  const user = new Map(dcUserFields(settings).map((f) => [f.path.toLowerCase(), f]));
  const own = new Map([...dcAllFields(schema.p.sets.items), ...schema.p.calcs.items].map((f) => [f.p.path.v.toLowerCase() || f.p.field.v.toLowerCase(), f]));
  const need = (path, must) => {
    const l = path.toLowerCase();
    if (used.has(l) || /^(системныеполя|systemfields)\./.test(l)) return;
    if (/^(параметрыданных|dataparameters)\./.test(l)) { if (must && m.param(path.slice(path.indexOf('.') + 1)) === undefined) dcFail(h, `Поле не найдено "${path}"`); return; }
    if (user.has(l)) {
      const f = user.get(l);
      used.add(l);
      for (const t of f.cases ? [] : [f.detail, f.total]) if (t.trim()) for (const x of dcNames(dcParse(h, t))) need(x, true);
      if (f.cases) for (const c of f.cases) for (const x of dcFilterFields(c.filter)) need(x, true);
      return;
    }
    if (!exists(path)) { if (must) dcFail(h, `Поле не найдено "${path}"`); return; }
    used.add(l);
    const f = m.fields.get(l), node = own.get(l), dot = path.indexOf('.');
    // An attribute is read of the nearest field above it: «Место.Сотрудник» of «Место.Сотрудник.Код».
    if (!f && dot > 0) { let up = path.slice(0, path.lastIndexOf('.')); while (up.includes('.') && !m.fields.has(up.toLowerCase())) up = up.slice(0, up.lastIndexOf('.')); need(up, must); }
    if (schema.templates) for (const x of dcTplNames(h, schema.templates.fields.get(l))) need(x);
    if (node && node.gap) dcUnknown(node.gap + ' «' + path + '»');
    const shown = node && dcPresOf(node);
    if (shown) for (const x of dcNames(dcParse(h, shown))) need(x, true);
    if (f && f.expr) for (const x of dcNames(f.expr)) need(x, true);
    if (resource(l)) for (const t of m.totals.get(l)) for (const x of dcNames(t.expr)) need(x, true);
  };
  const needOrder = (path) => { for (const o of dcOrdersOf(own.get(path.toLowerCase()))) for (const x of dcNames(dcParse(h, o.expr))) need(x, true); };
  const filter = (items, hidden, must = true) => { for (const f of dcFilterFields(items)) if (!(hidden && m.sets.some((x) => x.query && x.query.hidden.has(f.toLowerCase())))) need(f, must); };
  const merge = (a, b) => { const out = [...a, ...b.filter((c) => !a.some((q) => q.l === c.l))]; out.outer = b.outer; return out; };
  const chosen = (list, up) => list.filter(dcUsed).flatMap((i) => (i.kind === 'selectedAuto' ? up : i.kind === 'selectedGroup' ? chosen(i.p.items.items, up) : i.p.field.field == null ? dcUnknown() : (need(i.p.field.field), [{ l: i.p.field.field.toLowerCase() }])));
  const rest = (n, within = null, by = []) => {
    for (const o of n.p.order.p.items.items) if (dcUsed(o) && o.kind === 'orderItem' && o.p.field.field) {
      const name = o.p.field.field, l = name.toLowerCase();
      need(name);
      needOrder(name);
      if (within && used.has(l) && !resource(l) && !within.some((w) => l === w || l.startsWith(w + '.'))) dcFail(h, `Поле "${name}" не может быть использовано в группировке "${by.join(', ')}"`);
    }
    for (const c of n.p.look.p.items.items) if (dcUsed(c)) filter(c.p.filter.p.items.items, false, false);
  };
  // across — the fields of the other side of a table: an order may name them, it changes nothing.
  const namesOf = (list) => list.filter(dcUsed).flatMap((n) => [...(n.p.fields ? n.p.fields.p.items.items.filter((g) => dcUsed(g) && g.p.field && g.p.field.field).map((g) => g.p.field.field.toLowerCase()) : []), ...(n.p.structure ? namesOf(n.p.structure.items) : [])]);
  const walk = (list, up, above = [], across = []) => list.filter(dcUsed).map((n) => {
    if (n.kind === 'table') {
      for (const c of n.p.look.p.items.items) if (dcUsed(c)) filter(c.p.filter.p.items.items, false, false);
      const inner = [...merge(chosen(n.p.selection.p.items.items, up), up)];
      return { table: true, rows: walk(n.p.rows.items, inner, above, namesOf(n.p.columns.items)), columns: walk(n.p.columns.items, inner, above, namesOf(n.p.rows.items)) };
    }
    if (n.kind === 'chart') { const inner = [...merge(chosen(n.p.selection.p.items.items, up), up)]; return { table: true, rows: walk(n.p.points.items, inner, above, namesOf(n.p.series.items)), columns: walk(n.p.series.items, inner, above, namesOf(n.p.points.items)) }; }
    if (n.kind === 'nested') { const sub = schema.p.nested.items.find((q) => q.p.name.v === n.p.id.v); if (!sub) dcUnknown(`вложенная схема «${n.p.id.v}»`); if (n.p.settings.p.structure.items.some(dcUsed)) nested.set(n, dcSheetPlan(h, sub.p.schema, n.p.settings)); return { nested: true }; }
    if (n.kind !== 'group') dcUnknown('диаграмма');
    const by = n.p.fields.p.items.items.filter(dcUsed);
    for (const g of by) {
      if (g.kind === 'groupAuto') continue;
      if (g.p.field.field == null) dcUnknown();
      need(g.p.field.field, true);
      needOrder(g.p.field.field);
    }
    filter(n.p.filter.p.items.items, false);
    const names = by.filter((g) => g.kind !== 'groupAuto').map((g) => g.p.field.field), tpls = dcTemplatesOf(schema.templates, n.p.name.v, names.map((x) => x.toLowerCase()));
    for (const t of [tpls.row, tpls.foot, tpls.over, tpls.under, tpls.head]) for (const x of dcTplNames(h, t)) need(x);
    const all = [...above, ...names.map((x) => x.toLowerCase())];
    rest(n, names.length ? [...all, ...across] : null, names);
    const shown = chosen(n.p.selection.p.items.items, up);
    return { detail: !names.length, shown, children: walk(n.p.structure.items, [...merge(shown, up)], all, across) };
  });
  const nested = new Map();
  filter(settings.p.filter.p.items.items, true);
  rest(settings);
  const outer = chosen(settings.p.selection.p.items.items, []);
  outer.outer = true;
  const roots = walk(settings.p.structure.items, outer);
  return { m, roots, schema, settings, used, resource, nested };
}

/** What a field with no title of its own is called: the words of its name. */
export const dcTitle = (name) => { const t = String(name).split('.').pop().replace(/_+/g, ' ').trim().replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2').replace(/([\p{Lu}])(\p{Lu}[\p{Ll}\d])/gu, '$1 $2'); return t.split(' ').map((w, i, all) => (i && !(/^\p{Lu}{2,}$/u.test(w) || /^\p{Lu}$/u.test(w) && i === all.length - 1) ? w.toLowerCase() : i ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' '); };
/** A field of a folder with no title of its own is called after the folder. */
export function dcFolderTitle(folders, path) {
  const dot = path.lastIndexOf('.'), up = path.slice(0, dot).toLowerCase(), own = dot > 0 && (folders || []).find(([p]) => p.toLowerCase() === up);
  return own ? (own[1] || dcFolderTitle(folders, own[0]) || dcTitle(own[0])) + '.' + dcTitle(path.slice(dot + 1)) : '';
}
const dcNamed = (f) => f.title || (f.expr !== undefined ? '' : dcTitle(f.path));
const dcSaid = (m, l) => { const f = m.fields.get(l); return f ? dcNamed(f) || f.path : l; };
// The system fields a collection has columns of.
const DC_SYSTEM = [['serial', 'НомерПоПорядку', '№ п/п', 'serialnumber'], ['number', 'НомерПоПорядкуВГруппировке', '№ в группе', 'serialnumberingroup', 'groupserialnumber'], ['level', 'Уровень', 'Уровень', 'level'], ['inside', 'УровеньВГруппировке', 'Уровень в группе', 'levelingroup']]
  .map(([kind, name, title, ...more]) => ({ kind, name, title, names: [name.toLowerCase(), ...more] }));
// The plan of the output: what each element of the structure shows. Its errors are those of КомпоновщикМакета.
function dcPlan(h, schema, settings) {
  const m = dcModel(h, schema, settings);
  const exists = (path) => dcAttrField(h, m, path);
  const checkFilter = (items, hidden) => { for (const f of dcFilterFields(items)) if (!(hidden && m.sets.some((s) => s.query && s.query.hidden.has(f.toLowerCase()))) && !exists(f)) dcFail(h, `Поле не найдено "${f}"`); };
  checkFilter(settings.p.filter.p.items.items, true);
  const resource = (l) => m.totals.has(l);
  const expandSelected = (list, up) => list.filter(dcUsed).flatMap((i) => {
    if (i.kind === 'selectedAuto') return up.map((c) => ({ ...c, passed: true }));
    // A folder of fields is its fields.
    if (i.kind === 'selectedGroup') return expandSelected(i.p.items.items, up);
    if (i.p.field.field == null) return dcUnknown();
    // A collection has columns of the system fields only for the records of details.
    if (/^(системныеполя|systemfields)\./i.test(i.p.field.field)) { const own = DC_SYSTEM.find((q) => q.names.includes(i.p.field.field.split('.')[1].toLowerCase())); return own ? [{ l: 'системныеполя.' + own.names[0], own: own.kind, name: 'СистемныеПоля' + own.name, title: i.p.title.v || own.title, types: ['Null', 'Число'] }] : []; }
    if (/^(параметрыданных|dataparameters)\./i.test(i.p.field.field)) {
      const name = i.p.field.field.slice(i.p.field.field.indexOf('.') + 1), p = schema.p.params.items.find((q) => q.p.name.v.toLowerCase() === name.toLowerCase()), v = p && m.param(p.p.name.v);
      if (!p) return [];
      if (v === undefined) dcFail(h, 'Не установлено значение параметра' + (p.p.title.v ? ` "${p.p.title.v}"` : ''));
      const type = { num: 'Число', str: 'Строка', date: 'Дата', bool: 'Булево' }[v.k];
      return [{ l: 'параметрыданных.' + name.toLowerCase(), own: 'param', value: v, name: 'ПараметрыДанных' + p.p.name.v, title: i.p.title.v || 'Параметры.' + (p.p.title.v || p.p.name.v), types: type ? ['Null', type] : null }];
    }
    return exists(i.p.field.field) ? [{ l: i.p.field.field.toLowerCase(), title: i.p.title.v }] : [];
  });
  const expandOrder = (list, up) => list.filter(dcUsed).flatMap((i) => (i.kind === 'orderAuto' ? [{ auto: true, items: up }] : exists(i.p.field.field) ? [{ l: i.p.field.field.toLowerCase(), desc: dcTail(i.p.dir) === 'Убыв' }] : []));
  // A group with no order of its own takes that of the settings, without the order by its fields; the records take none.
  const given = (list) => list.flatMap((s) => (s.auto ? given(s.items) : [s]));
  const outputOf = (n, name) => { const i = n.p.output.p.items.items.find((x) => x.p.param.field.toLowerCase() === name.toLowerCase()); return i && dcUsed(i) ? i.p.value : null; };
  const build = (list, above, selected, order, carried = [], loose = []) => list.filter(dcUsed).map((n) => {
    if (n.kind !== 'group') dcFail(h, 'Не поддерживается вывод таблиц и диаграмм в универсальную коллекцию значений');
    const own = n.p.fields.p.items.items.filter(dcUsed);
    const auto = own.some((g) => g.kind === 'groupAuto');
    if (auto && own.length > 1) dcUnknown();
    let tree = null, adds = null;
    const by = auto ? [] : own.map((g) => {
      if (g.p.field.field == null) dcUnknown();
      const kind = dcTail(g.p.kind), more = dcTail(g.p.add);
      if (kind !== 'БезИерархии' && kind !== 'Элементы') { if (!/^(Иерархия|ТолькоИерархия)$/.test(kind)) dcUnknown(); if (kind === 'ТолькоИерархия' && own.length > 1) dcFail(h, "Использование группировки 'Только иерархия' допустимо только при группировке по одному полю"); tree ||= { l: g.p.field.field.toLowerCase(), only: kind === 'ТолькоИерархия' }; }
      if (more !== 'БезДополнения') { if (own.length > 1) dcFail(h, 'Дополнение в периоде может быть выполнено только по одному полю'); adds = { kind: DC_PERIOD_ADDS[more] || more, from: g.p.from, to: g.p.to }; }
      if (!exists(g.p.field.field)) dcFail(h, `Поле не найдено "${g.p.field.field}"`);
      return g.p.field.field.toLowerCase();
    });
    const detail = !by.length, all = [...above, ...by];

    const picked = expandSelected(n.p.selection.p.items.items, selected);
    // «Авто» shows the fields of the group even where nobody has chosen them, before the others.
    const chosen = n.p.selection.p.items.items.some((i) => dcUsed(i) && i.kind === 'selectedAuto') ? [...by.filter((l) => !picked.some((c) => c.l === l)).map((l) => ({ l, title: '' })), ...picked] : picked, sort = n.p.order.p.items.items.length ? expandOrder(n.p.order.p.items.items, order) : detail ? [] : given(order);
    const shown = [], seen = new Set();
    const under = (l, list) => list.some((a) => l === a || l.startsWith(a + '.'));
    if (!detail) for (const c of chosen) if (!c.passed && !c.own && !under(c.l, all) && !resource(c.l)) dcFail(h, `Поле "${dcSaid(m, c.l)}" не может быть использовано в группировке "${by.map((l) => dcSaid(m, l)).join(', ')}"`);
    // A system field or a parameter is shown by the group that chose it itself, and by what is inside.
    for (const c of chosen) if (!seen.has(c.l) && (detail && (c.own || !c.passed || !under(c.l, above)) || !detail && (c.own ? !c.passed || carried.some((q) => q.l === c.l) : under(c.l, all) || resource(c.l)))) { seen.add(c.l); shown.push(c); }
    for (const c of carried) if (!seen.has(c.l)) { seen.add(c.l); shown.push({ ...c, beside: true }); }
    // Where the totals and the record of the group itself go: a collection has them only before what is inside.
    const wordOf = (name) => { const v = outputOf(n, name) || outputOf(settings, name); return v ? dcTail(v) : 'Авто'; }, sums = wordOf('РасположениеИтогов'), self = wordOf('РасположениеГруппировки');
    if (!detail && sums === 'Нет') shown.splice(0, shown.length, ...shown.filter((c) => !resource(c.l)));
    // A field of a group above chosen by the records themselves makes them separate records too.
    // So does a field of «Только иерархия»: the records lying in one folder have different values of it.
    const free = shown.filter((c) => !c.own && !resource(c.l) && (!c.passed || !under(c.l, all))).concat(chosen.filter((c) => under(c.l, loose))), single = detail && !free.length && (!!above.length || shown.length > 0);
    const filter = n.p.filter.p.items.items;
    checkFilter(filter, false);
    if (above.length && filter.some(dcUsed)) dcUnknown();
    const top = outputOf(n, 'КоличествоЗаписей') || null;
    const shareOf = outputOf(n, 'ПроцентЗаписей');
    if (top && top.k !== 'num' || shareOf && shareOf.k !== 'num') dcUnknown();
    // Records under a group with nothing of their own to show are one record of it.
    const el = { name: n.p.name && n.p.name.k === 'str' ? n.p.name.v : '', by, all, above, shown, sort, filter, detail: detail && !single, whole: single, limit: top ? top.v : null, share: shareOf ? Number(shareOf.v) : 0, tree, adds, bare: !detail && sums === 'Конец', hidden: !detail && /^(Конец|Нет)$/.test(self),
      overall: tree && tree.only ? /^(Конец|НачалоИКонец)$/.test(sums) || self === 'Конец' : detail || !/^(Конец|Нет)$/.test(self) };
    // A folder counts its totals by the expressions meant for the hierarchy of its field.
    if (tree) { const deep = tree.l + ' иерархия'; el.marks = [...all, deep]; el.over = { ...el, marks: [...all.filter((l) => l !== tree.l), deep] }; }
    el.children = build(n.p.structure.items, all, [...chosen, ...selected.filter((c) => !chosen.some((q) => q.l === c.l))], order, shown.filter((c) => c.own), tree && tree.only ? [...loose, tree.l] : loose);
    if (detail && el.children.length) dcUnknown();
    return el;
  });
  const roots = build(settings.p.structure.items, [], expandSelected(settings.p.selection.p.items.items, []), expandOrder(settings.p.order.p.items.items, []));
  const place = dcTail(outputOf(settings, 'ВертикальноеРасположениеОбщихИтогов') || DC_ENUM('.Авто'));
  // The type of a new column: undefined — none, null — not known.
  const typeOf = (l) => {
    const over = (list) => list.some((el) => ((!el.detail && el.shown.some((c) => c.l === l)) || over(el.children)));
    const f = m.fields.get(l), number = ['Null', 'Число'];
    { const own = !f.expr && !(resource(l) && over(roots)) && (f.attr || f.set && f.set.query) ? dcTypesOf(h, m, f) : null; if (own) return ['Null', ...own.types.filter((t) => t !== 'Null')]; if (f.attr) return null; }
    if (resource(l) && over(roots)) {
      const own = m.totals.get(l);
      if (own.length > 1) return null;
      if (own[0].groups.length) return resourceShown(l, own[0]) ? null : ['Null'];
      const e = own[0].expr;
      if (e.type === 'Aggregate') return ['Sum', 'Count', 'Avg'].includes(e.aggregateType) ? number : undefined;
      return e.type === 'Identifier' ? undefined : null;
    }
    return !f.expr ? undefined : f.expr.type === 'BinaryOp' && ['-', '*', '/'].includes(f.expr.operator) ? number : null;
  };
  const resourceShown = (l, t) => { const at = (list) => list.some((el) => (el.shown.some((c) => c.l === l) && el.by.some((g) => t.groups.includes(g))) || at(el.children)); return at(roots); };
  // The columns: the fields in the order they come, the resources after them.
  const columns = [];
  const walk = (list, res) => { for (const el of list) { for (const c of el.shown) if (resource(c.l) === res && !columns.some((x) => x.l === c.l)) columns.push(c.own ? { l: c.l, name: c.name, title: c.title, types: c.types } : { l: c.l, name: m.fields.get(c.l).path.replace(/\./g, ''), title: c.title || dcNamed(m.fields.get(c.l)), types: typeOf(c.l) }); walk(el.children, res); } };
  walk(roots, false); walk(roots, true);
  const used = new Set();
  const need = (l, name = l) => { if (l === '*') dcFail(h, 'Синтаксическая ошибка'); if (used.has(l)) return; used.add(l); if (/^(системныеполя|параметрыданных)\./.test(l)) return; if (!exists(name)) dcFail(h, `Поле не найдено "${name}"`); const f = m.fields.get(l); if (f && f.attr) need(f.attr.owner); if (f && f.expr) for (const x of dcNames(f.expr)) need(x.toLowerCase(), x); };
  const read = (list) => { for (const el of list) { for (const l of [...el.by, ...el.shown.map((c) => c.l)]) { need(l); if (resource(l)) for (const t of m.totals.get(l)) for (const x of dcNames(t.expr)) need(x.toLowerCase(), x); } read(el.children); } };
  read(roots);
  const blank = (list) => list.some((el) => !el.shown.length || blank(el.children));
  if (columns.length && blank(roots)) dcUnknown();
  return { m, roots, place, columns, schema, settings, used, resource };
}

/** What a field of the scheme is ordered by in place of itself. */
export const dcOrdersOf = (node) => (node && node.p.orders ? node.p.orders.items.map((o) => ({ expr: o.p.expr.k === 'str' ? o.p.expr.v : dcUnknown('выражение упорядочивания'), desc: dcTail(o.p.dir) === 'Убыв' })).filter((o) => o.expr.trim()) : []);
/** The keys records are compared by: a field with order expressions is them, counted over the first record. */
export const dcOrderKeys = (keys, ordersOf, parse) => keys.flatMap((k) => { const own = ordersOf(k.l); return own && own.length ? own.map((o) => ({ l: k.l, expr: parse(o.expr), desc: k.desc !== o.desc })) : [k]; });
// The fields the output takes from the data, as 1C counts them: those its groups can show and order by, the ones of filters
// and conditions they can check. `detail` — records are put out, `sums` — whether the totals can be counted by the query.
function dcKept(h, plan) {
  const { m, settings, schema } = plan, fields = new Set(), out = { fields, detail: false, sums: 'no' };
  const node = new Map([...dcAllFields(schema.p.sets.items), ...schema.p.calcs.items].map((f) => [f.p.path.v.toLowerCase() || f.p.field.v.toLowerCase(), f])), totals = new Set();
  const add = (path) => {
    const l = path.toLowerCase(), f = m.fields.get(l);
    if (fields.has(l) || /^(системныеполя|systemfields|параметрыданных|dataparameters)\./.test(l)) return;
    fields.add(l);
    if ((!f || f.attr) && l.includes('.')) add(path.slice(0, f ? f.attr.owner.length : path.indexOf('.')));
    const n = node.get(l), shown = n && dcPresOf(n);
    if (shown) for (const x of dcNames(dcParse(h, shown))) add(x);
    if (f && f.expr) for (const x of dcNames(f.expr)) add(x);
  };
  const total = (l) => { if (totals.has(l) || !m.totals.has(l)) return; totals.add(l); for (const t of m.totals.get(l)) for (const x of dcNames(t.expr)) add(x); };
  const take = (path, all, detail) => {
    const l = path.toLowerCase();
    if (m.totals.has(l)) { total(l); if (detail) add(path); return true; }
    if (!detail && !all.some((a) => l === a || l.startsWith(a + '.'))) return false;
    add(path);
    return true;
  };
  const byOrder = (own) => { for (const o of dcOrdersOf(own)) for (const x of dcNames(dcParse(h, o.expr))) add(x); };
  const chosen = (list, up) => list.filter(dcUsed).flatMap((i) => (i.kind === 'selectedAuto' ? up : i.kind === 'selectedGroup' ? chosen(i.p.items.items, up) : i.p.field.field == null ? [] : [i.p.field.field]));
  const orders = (list) => list.filter(dcUsed).filter((o) => o.kind === 'orderItem' && o.p.field.field).map((o) => o.p.field.field);
  const looks = (n) => (n.p.look ? n.p.look.p.items.items : []).filter(dcUsed).flatMap((c) => dcFilterFields(c.p.filter.p.items.items));
  const topOrder = orders(settings.p.order.p.items.items), topLooks = looks(settings);
  const byOf = (list) => list.filter(dcUsed).flatMap((n) => [...(n.p.fields ? n.p.fields.p.items.items.filter((g) => dcUsed(g) && g.p.field && g.p.field.field).map((g) => g.p.field.field.toLowerCase()) : []), ...(n.p.structure ? byOf(n.p.structure.items) : [])]);
  const walk = (list, up, above, across, upLooks) => { for (const n of list.filter(dcUsed)) {
    if (n.kind === 'nested') continue;
    const shown = chosen(n.p.selection.p.items.items, up), low = [...new Set([...shown, ...up])];
    if (n.kind === 'table') { walk(n.p.rows.items, low, above, byOf(n.p.columns.items), [...upLooks, ...looks(n)]); walk(n.p.columns.items, low, above, byOf(n.p.rows.items), [...upLooks, ...looks(n)]); continue; }
    if (n.kind === 'chart') { walk(n.p.points.items, low, above, byOf(n.p.series.items), [...upLooks, ...looks(n)]); walk(n.p.series.items, low, above, byOf(n.p.points.items), [...upLooks, ...looks(n)]); continue; }
    if (n.kind !== 'group') continue;
    const by = n.p.fields.p.items.items.filter((g) => dcUsed(g) && g.p.field && g.p.field.field).map((g) => g.p.field.field), detail = !by.length, all = [...above, ...by.map((x) => x.toLowerCase())], seen = [...all, ...across], order = n.p.order.p.items.items.filter(dcUsed);
    if (detail) out.detail = true;
    by.forEach(add);
    for (const x of shown) if (take(x, all, detail) && schema.templates) for (const y of dcTplNames(h, schema.templates.fields.get(x.toLowerCase()))) add(y);
    const tpls = dcTemplatesOf(schema.templates, n.p.name.v, by.map((x) => x.toLowerCase()));
    for (const t of [tpls.row, tpls.foot, tpls.over, tpls.under, tpls.head]) for (const x of dcTplNames(h, t)) { add(x); total(x.toLowerCase()); }
    // «Авто» and an empty order are those of the settings; records with no order of their own have none.
    for (const x of [...orders(order), ...(order.some((o) => o.kind === 'orderAuto') || (!order.length && !detail) ? topOrder : [])]) if (take(x, all, detail)) { const own = node.get(x.toLowerCase()); byOrder(own); }
    if (order.some((o) => o.kind === 'orderAuto') && !topOrder.some((x) => m.totals.has(x.toLowerCase()) || all.some((a) => x.toLowerCase() === a || x.toLowerCase().startsWith(a + '.')))) for (const x of by) byOrder(node.get(x.toLowerCase()));
    for (const x of dcFilterFields(n.p.filter.p.items.items)) take(x, seen, true);
    for (const x of [...upLooks, ...looks(n)]) take(x, seen, detail);
    walk(n.p.structure.items, low, all, across, upLooks);
  } };
  walk(settings.p.structure.items, chosen(settings.p.selection.p.items.items, []), [], [], topLooks);
  // A field only the filter names is not among those of the query: 1C puts the condition inside.
  out.filtered = dcFilterFields(settings.p.filter.p.items.items).some((f) => m.fields.has(f.toLowerCase()) && !fields.has(f.toLowerCase()));
  out.filter = dcFilterFields(settings.p.filter.p.items.items).length > 0;
  for (const f of dcFilterFields(settings.p.filter.p.items.items)) add(f);
  if (m.sets.length > 1) for (const l of m.links) for (const x of [l.p.fromExpr.v, l.p.toExpr.v]) for (const y of dcNames(dcParse(h, x))) add(y);
  for (const f of schema.p.sets.items.flatMap((x) => dcAllFields([x]))) if (f.required) add(f.p.path.v || f.p.field.v);
  if (totals.size) {
    const found = [];
    const go = (x) => { if (!x || typeof x !== 'object') return; if (x.type === 'Aggregate') { found.push(x); if (dcGivesList(x.expression)) lists = true; } else { if (dcGivesList(x) || /^(соединитьстроки|joinstrings)$/i.test(x.name || '')) lists = true; Object.values(x).forEach(go); } };
    let lists = false;
    for (const l of totals) for (const t of m.totals.get(l)) go(t.expr);
    out.sums = found.some((a) => /Count/.test(a.aggregateType) || a.distinct) ? 'no' : found.length && found.every((a) => /^(Sum|Min|Max)$/.test(a.aggregateType) && a.expression && a.expression.type === 'Identifier') && !lists ? 'yes' : 'maybe';
  }
  return out;
}
export function dcRows(h, plan, external) {
  const { m, settings } = plan;
  const filter = settings.p.filter.p.items.items;
  const kept = dcKept(h, plan);
  const loadRows = (set, wanted = kept.fields) => {
    if (set.parts) { const inner = new Set([...set.columns].filter(([, path]) => wanted.has(path.toLowerCase())).map(([l]) => l)); return { set, rows: set.parts.flatMap((part) => loadRows(part, inner).rows.map((r) => new Map([...set.columns].map(([l, path]) => [path.toLowerCase(), r.get(l) || { k: 'null' }])))) }; }
    if (!set.query) {
      const t = external.get(set.node.p.object.v.toLowerCase());
      if (!t || t.k !== 'array' || !(t.valueTable || t.tabular) || t.rowsUnknown || t.conds.some(Boolean)) dcUnknown(`строки внешнего набора «${set.node.p.object.v}»`);
      return { set, rows: t.items.map((r) => new Map([...set.columns].map(([c, path]) => { const f = r.map.get(c); const v = f ? h.force(f.value) : h.UNDEF; if (v.k === 'unknown') dcUnknown(`значение колонки «${c}» внешнего набора`); return [path.toLowerCase(), v]; }))) };
    }
    const q = set.query;
    const hiddenUsed = dcFilterFields(filter).filter((f) => !m.fields.has(f.toLowerCase()) && q.hidden.has(f.toLowerCase()));
    const optional = [];
    const build = (parts, before) => {
      let text = '';
      for (const p of parts) {
        if (p.text != null) { text += p.text; continue; }
        if (p.join) { const own = build(p.join, before + text); optional.push(own); text += '\n' + own + '\n'; continue; }
        // «&Начало {(&НачалоПериода)}»: the parameter that is set takes the place of what is written before it.
        if (p.given) {
          if (m.param(p.given) === undefined) continue;
          const was = dcLastPart(before + text).text;
          if (was.trim()) { if (was.length > text.length) dcUnknown('период {…} в параметрах виртуальной таблицы'); text = text.slice(0, text.length - was.length); }
          text += '&' + p.given;
          continue;
        }
        if (p.conds) { if (dcFilterFields(filter).some((f) => p.conds.includes(f.toLowerCase().split('.')[0]))) dcUnknown('отбор внутри виртуальной таблицы запроса');
          const terms = p.terms.filter((c) => dcTextParams(c).every((n) => m.param(n) !== undefined)).map((c) => '(' + c + ')'), own = dcLastPart(before + text);
          if (terms.length && /(^|[\s)])(ИЛИ|OR)(?![\p{L}\d_])/iu.test(own.flat)) dcUnknown('условие {…} после «ИЛИ»');
          if (terms.length) text += (own.text.trim() ? ' И ' : '') + terms.join(' И ');
          continue;
        }
        if (!p.where) continue;
        const terms = p.where.filter((c) => c.text && dcTextParams(c.text).every((n) => m.param(n) !== undefined)).map((c) => '(' + c.text + ')');
        if (hiddenUsed.length) dcHidden(filter, hiddenUsed, q.hidden, terms);
        // The condition joins the ГДЕ before it, when there is one.
        const late = terms.length ? dcLate(text) : -1, tail = late < 0 ? '' : text.slice(late);
        if (late >= 0) text = text.slice(0, late);
        if (terms.length) text += (/(^|[\s)])(ГДЕ|WHERE)[\s(](?![\s\S]*(^|\s)(ВЫБРАТЬ|SELECT|СГРУППИРОВАТЬ|GROUP)\s)/i.test(dcLevel(before + text)) ? ' И ' : ' ГДЕ ') + terms.join(' И ');
        if (tail) text += '\n' + tail;
      }
      return text;
    };
    if ((q.top && kept.filter) || (kept.filtered && kept.detail && (q.grouped || q.distinct || q.merged))) dcUnknown('отбор по полю внутри запроса с группировкой, РАЗЛИЧНЫЕ или ПЕРВЫЕ');
    let text = build(q.parts, '');
    const names = new Set([...set.columns].filter(([, path]) => wanted.has(path.toLowerCase())).map(([c]) => c));
    // With no records shown 1C sums up in the query itself: what is «different» or «first» there is counted after that.
    const sums = kept.detail || q.grouped || !(q.distinct || q.merged || q.top) ? 'no' : kept.sums, plain = sums !== 'no' && q.distinct && !q.merged && !q.top && sums === 'yes';
    if (sums !== 'no' && !plain) dcUnknown('итоги по запросу с РАЗЛИЧНЫЕ, ПЕРВЫЕ или ОБЪЕДИНИТЬ');
    if (optional.length || plain || q.columns.some((c) => !names.has(c.toLowerCase()))) {
      const ast = dcqPrune(q.core, text, names, optional, dcUnknown);
      if (plain) { const last = ast.queries[ast.queries.length - 1]; for (const s of [last, ...(last.unions || []).map((u) => u.statement)]) delete s.distinct; }
      text = q.core.formatSdbl(ast);
    }
    const params = dcTextParams(text).map((n) => { const v = n.startsWith('ф_') ? n : m.param(n); if (v === undefined) dcFail(h, `Не задано значение параметра "${n}"`); return [n, typeof v === 'string' ? h.force(plan.hiddenValues.get(n)) : v]; });
    const r = h.runQuery(h.str(text), h.structOf(params.map(([n, v]) => [h.str(n), v]), false));
    if (!r || r.k !== 'rec' || !r.result) dcUnknown(`результат запроса набора «${set.node.p.name.v}»`);
    return { set, rows: r.result.map((row) => new Map([...set.columns].filter(([c]) => row.has(c)).map(([c, path]) => [path.toLowerCase(), row.get(c)]))) };
  };
  const loaded = m.sets.map((set) => loadRows(set));
  function dcHidden(items, names, hidden, terms) {
    plan.hiddenValues ||= new Map();
    for (const f of items.filter(dcUsed)) {
      if (f.kind === 'filterGroup') { if (dcFilterFields([f]).some((x) => names.includes(x))) dcUnknown(); continue; }
      if (f.p.left.field == null || !names.includes(f.p.left.field)) continue;
      const op = { 'Равно': '=', 'НеРавно': '<>', 'Больше': '>', 'БольшеИлиРавно': '>=', 'Меньше': '<', 'МеньшеИлиРавно': '<=', 'ВСписке': 'В' }[dcTail(f.p.op)];
      if (!op) dcUnknown();
      const key = 'ф_' + (plan.hiddenValues.size + 1);
      plan.hiddenValues.set(key, f.p.right);
      terms.push('((' + hidden.get(f.p.left.field.toLowerCase()) + ') ' + (op === 'В' ? 'В (&' + key + ')' : op + ' &' + key) + ')');
    }
  }
  // The sets linked: each record of the source with those of the destination, or alone.
  let rows = loaded.length ? loaded[0].rows : [];
  const done = new Set(loaded.length ? [m.sets[0].node.p.name.v.toLowerCase()] : []);
  const needed = loaded.slice(1).filter((x) => [...x.set.columns.values()].some((p) => plan.used.has(p.toLowerCase()) || dcFilterFields(filter).some((f) => f.toLowerCase() === p.toLowerCase())));
  const parts = [];
  for (const x of needed) {
    const links = m.links.filter((l) => l.p.to.v.toLowerCase() === x.set.node.p.name.v.toLowerCase());
    // A set with no link is put out by the groups of its own fields: its records are another part (dcPartOf).
    if (!links.length && plan.apart) { parts.push({ paths: new Set([...x.set.columns.values()].map((p) => p.toLowerCase())), rows: x.rows }); continue; }
    if (!links.length || links.some((l) => !done.has(l.p.from.v.toLowerCase()) || l.p.from.v !== links[0].p.from.v)) dcUnknown('связь наборов данных');
    const pairs = links.map((l) => [dcParse(h, l.p.fromExpr.v), dcParse(h, l.p.toExpr.v)]);
    const ctx = { field: (r, n) => r.get(n.toLowerCase()) ?? dcUnknown(), param: m.need };
    const shared = [...x.set.columns.values()].map((p) => p.toLowerCase());
    rows = rows.flatMap((r) => {
      const found = x.rows.filter((y) => pairs.every(([a, b]) => { const u = dcEval(h, a, { ...ctx, row: r }), v = dcEval(h, b, { ...ctx, row: y }); return !dcNull(u) && !dcNull(v) && dcSame(u, v); }));
      return found.length ? found.map((y) => new Map([...y, ...r])) : [new Map([...shared.map((p) => [p, { k: 'null' }]), ...r])];
    });
    done.add(x.set.node.p.name.v.toLowerCase());
  }
  if (!parts.length) return rows;
  const first = new Set(m.sets.filter((s) => done.has(s.node.p.name.v.toLowerCase())).flatMap((s) => [...s.columns.values()]).map((p) => p.toLowerCase()));
  const all = [{ paths: first, rows }, ...parts];
  return Object.assign(all.flatMap((q, part) => q.rows.map((r) => Object.assign(r, { part }))), { parts: all.map((q) => q.paths) });
}
const dcTextParams = (text) => [...new Set([...text.replace(/"(?:[^"]|"")*"|\/\/[^\n]*/g, ' ').matchAll(/&([\p{L}_][\p{L}\d_]*)/gu)].map((m) => m[1]))];

// The records of the output: { cells: Map(field -> value), children }.
function dcCompose(h, plan, external) {
  const { m } = plan;
  if (!plan.columns.length) return [];
  const places = dcPlaces();
  h.dcOutside = plan.outside;
  const rows = dcRows(h, plan, external);
  const field = (row, name) => {
    const l = name.toLowerCase();
    if (row.has(l)) return row.get(l);
    const f = m.fields.get(l);
    if (f && f.attr) { const v = dcAttrOf(h, field(row, f.attr.owner), f.attr.name); if (!v) return dcNull(field(row, f.attr.owner)) ? { k: 'null' } : dcUnknown(`реквизит через точку «${f.path}»`); row.set(l, v); return v; }
    if (!f || !f.expr) return dcUnknown();
    row.set(l, null);
    const v = dcBlank(() => dcEval(h, f.expr, { row, field: (r, n) => field(r, n) || dcUnknown(), param: m.need }));
    row.set(l, v);
    return v;
  };
  const ctx = { field, param: m.need };
  const settingsFilter = plan.settings.p.filter.p.items.items;
  const seen = (items) => items.filter((f) => f.kind === 'filterGroup' || !dcFilterFields([f]).some((x) => !m.fields.has(x.toLowerCase())));
  const all = rows.filter(dcFilterTest(h, seen(settingsFilter), field));
  const roles = new Map(dcAllFields(plan.schema.p.sets.items).filter((f) => f.role).map((f) => [(f.p.path.v || f.p.field.v).toLowerCase(), f.role])), held = dcBalances(roles, all, field);
  // The balances are of the whole query: with one of them put out the groups a period has none of are there as well.
  const carried = plan.columns.some((c) => plan.resource(c.l) && ((roles.get(c.l) || {}).balance || (m.totals.get(c.l) || []).some((t) => dcAsksBalance(roles, t.expr))));
  const sidesOf = (el, list) => [[el ? el.marks || el.all : [], list]];
  const lead = (list) => list.lead || list[0], sumOf = (l, list, el) => total(l, list, el);
  // A resource over records: by the last of its expressions meant for this place.
  const total = (l, list, el) => {
    const own = m.totals.get(l), fits = own.filter((t) => t.groups.length && el && t.groups.some((g) => (el.marks || el.all).includes(g)));
    const t = fits[0] || own.find((x) => !x.groups.length);
    if (!t) return h.UNDEF;
    if (el && t.groups.length && !t.groups.some((g) => el.by.includes(g.replace(/ (иерархия|hierarchy)$/, '')))) dcUnknown();
    // A field with no aggregate function: its last value.
    if (/Identifier$/.test(t.expr.type)) return list.length ? field(list[list.length - 1], t.expr.name || t.expr.parts.join('.')) : { k: 'null' };
    const v = dcBlank(() => dcEval(h, t.expr, { ...ctx, group: list, all, at: places.of(list), balance: (name, own) => held.of(name, own, own === list ? sidesOf(el, list) : null) }));
    return v.k === 'dcrows' || v.k === 'dctype' ? dcUnknown('таблица значений или тип в коллекции значений') : v;
  };
  const ordersOf = new Map([...dcAllFields(plan.schema.p.sets.items), ...plan.schema.p.calcs.items].map((f) => [f.p.path.v.toLowerCase() || f.p.field.v.toLowerCase(), dcOrdersOf(f)]));
  const sorted = (nodes, el) => {
    const keys = [];
    // «Авто» orders by those fields of the group that are not ordered by themselves beside it.
    const named = new Set(el.sort.filter((s) => !s.auto).map((s) => s.l));
    const can = (l) => (el.detail ? true : el.all.some((a) => l === a || l.startsWith(a + '.')) || plan.resource(l));
    const flat = (list) => list.flatMap((s) => (s.auto ? flat(s.items) : can(s.l) ? [s] : []));
    for (const s of el.sort) {
      if (!s.auto) { if (can(s.l)) keys.push(s); continue; }
      const own = flat(s.items);
      if (own.length) keys.push(...own); else if (el.by.length) { keys.push(...el.by.filter((l) => !named.has(l)).map((l) => ({ l, desc: false }))); }
    }
    if (!keys.length || nodes.length < 2) return nodes;
    keys.splice(0, keys.length, ...dcOrderKeys(keys, (l) => ordersOf.get(l), (t) => dcParse(h, t)));
    const read = new Map(nodes.map((n) => [n, keys.map((k) => (n.folder && k.l !== el.tree.l && el.by.includes(k.l) ? null : k.expr ? dcEval(h, k.expr, { ...ctx, row: lead(n.rows) }) : !el.detail && plan.resource(k.l) ? sumOf(k.l, n.rows, n.folder ? el.over : el) : field(lead(n.rows), k.l)))]));
    return nodes.map((n, i) => ({ n, i })).sort((a, b) => {
      const x = read.get(a.n), y = read.get(b.n);
      for (let j = 0; j < keys.length; j++) { const c = !x[j] || !y[j] ? !x[j] - !y[j] : dcRefOrder(h, x[j], y[j], (v) => (/\.(ПустаяСсылка|EmptyRef)$/i.test(v.text) ? '' : h.text(v) ?? dcUnknown(`представление значения «${v.text}»`))); if (c) return keys[j].desc ? -c : c; }
      return a.i - b.i;
    }).map((x) => x.n);
  };
  // The numbers of the records put out, all of them and those of a group.
  let serial = 0, number = 0, deep = 1, inside = 1;
  const ownOf = (el, c) => (c.own === 'param' ? c.value : h.num(c.own === 'serial' ? serial : c.own === 'number' ? number : c.own === 'level' ? deep : inside));
  const cells = (el, list, record, by = el) => new Map(el.shown.map((c) => [c.l, c.own ? ownOf(el, c) : !record && (el.bare && plan.resource(c.l) || by !== el && c.l !== el.tree.l && el.by.includes(c.l)) ? h.UNDEF : record ? field(list[0], c.l) : plan.resource(c.l) ? sumOf(c.l, list, by) : field(list.said || lead(list), c.l)])
    .concat(plan.columns.filter((c) => el.all.some((a) => c.l === a || c.l.startsWith(a + '.')) && !el.shown.some((x) => x.l === c.l)).map((c) => [c.l, by !== el && c.l !== el.tree.l && el.by.includes(c.l) ? h.UNDEF : field(list.said || lead(list), c.l)])));
  const mostOf = (el, n) => { const b = el.share > 0 ? Math.max(1, Math.ceil((n * el.share) / 100 - 1e-9)) : null; return b === null ? el.limit : el.limit == null ? b : Math.min(el.limit, b); };
  // A record of fields alone: a period or a folder with no data of its own.
  const stand = (el, list, l, v) => { const row = new Map([...m.fields.keys()].map((k) => [k, { k: 'null' }])); if (list.length || list.lead) for (const a of el.above) row.set(a, field(lead(list), a)); return row.set(l, v); };
  const edgeOf = (v) => { const own = v && v.field != null && /^(?:ПараметрыДанных|DataParameters)\.(.+)$/i.exec(v.field); if (v && v.field != null) v = own ? m.need(own[1]) : dcUnknown(); return !v ? '' : v.k === 'date' ? (/^0001/.test(v.v) ? '' : v.v.padEnd(14, '0')) : v.k === 'enum' ? dcTail(v) : ''; };
  // The records put under their parents: { rows, folder, kids }; with only the hierarchy those that lie in a folder itself are { rows, loose }.
  const known = new Map(), grown = (el, nodes, list) => {
    // The records in a folder go in the order of the data; where the same hierarchy was put out before, those with a value met there come first.
    const met = (known.has(el) ? known : known.set(el, new Set())).get(el), l = el.tree.l, seen = new Map(), roots = [], first = new Set(met.size ? list.filter((r) => met.has(dcKey(field(r, l)))) : []);
    const order = new Map([...first, ...list.filter((r) => !first.has(r))].map((r, i) => [r, i]));
    const at = (v) => { const k = dcKey(v); if (seen.has(k)) return seen.get(k); const t = { v, leaves: [], subs: [] }, up = dcParentOf(h, v); seen.set(k, t); (up ? at(up).subs : roots).push(t); return t; };
    for (const n of nodes) at(field(lead(n.rows), l)).leaves.push(n);
    const settle = (all) => { all = sorted(all, el); return { all, kids: mostOf(el, all.length) != null ? all.slice(0, mostOf(el, all.length)) : all }; };
    const folder = (t) => { const own = el.tree.only ? loosened(t) : settle([...t.leaves, ...t.subs.map(made)]), rows = own.kids.flatMap((n) => n.rows); rows.lead = stand(el, el.tree.only ? rows : list, l, t.v); return { rows, folder: true, ...own }; };
    const made = (t) => (!t.subs.length && t.leaves.length < 2 ? t.leaves[0] : folder(t));
    const loosened = (t) => { const rows = [...t.leaves, ...t.subs.filter((q) => !q.subs.length).flatMap((q) => q.leaves)].flatMap((n) => n.rows).sort((a, b) => order.get(a) - order.get(b)), own = settle(t.subs.filter((q) => q.subs.length).map(folder)); return { ...own, kids: [...(rows.length ? [{ rows, loose: true }] : []), ...own.kids] }; };
    const out = el.tree.only ? loosened({ leaves: [], subs: roots }) : settle(roots.map(made));
    const stay = (own, up) => { for (const n of own.all) places.put(n.folder ? el.over : el, [n], up); places.order(own.all, null, mostOf(el, own.all.length)); for (const n of own.kids) if (n.folder) stay(n, n.rows); };
    stay(out, list);
    for (const k of seen.keys()) met.add(k);
    return out.kids;
  };
  // `at` — the level of its records: those of a hierarchy take the levels of its folders, and what is inside them goes on from there.
  const output = (el, list, over = false, at = 1) => {
    let nodes;
    if (el.whole) nodes = list.length ? [{ rows: list.slice() }] : [];
    else if (el.detail) nodes = list.map((r) => ({ rows: [r] }));
    else {
      const parts = new Map();
      for (const r of list) { const k = el.by.map((l) => dcKey(field(r, l))).join('\u0001'); if (!parts.has(k)) parts.set(k, []); parts.get(k).push(r); }
      nodes = [...parts.values()].map((x) => ({ rows: x }));
      if (carried && el.above.length) for (const r of held.absent(el.by, list, [[el.above, list]])) { const own = stand(el, list, el.by[0], field(r, el.by[0])); for (const l of el.by) own.set(l, field(r, l)); nodes.push({ rows: Object.assign([], { lead: own, said: r }) }); }
      if (el.adds && (list.length || !el.above.length)) for (const v of dcPeriodDates(nodes.map((n) => field(n.rows[0], el.by[0])), el.adds.kind, edgeOf(el.adds.from), edgeOf(el.adds.to))) nodes.push({ rows: Object.assign([], { lead: stand(el, list, el.by[0], { k: 'date', v }) }) });
    }
    if (el.tree) {
      if (el.having && !el.tree.only) nodes = nodes.filter((n) => el.having(n.rows, el));
      let count = 0;
      const own = el.shown.some((c) => c.own === 'serial'), under = (n, level) => el.children.flatMap((c) => output(c, n.rows, false, level).records);
      const put = (n, level) => {
        const kids = (to) => (n.folder ? n.kids.flatMap((q) => put(q, to)) : under(n, to));
        if (n.loose) return under(n, level);
        if (el.hidden) return kids(level + 1);
        if (own) serial++;
        number = ++count; deep = level; inside = level - at + 1;
        return [{ cells: cells(el, n.rows, false, n.folder ? el.over : el), children: kids(level + 1) }];
      };
      let kept = nodes.flatMap((n) => n.rows);
      const out = grown(el, nodes, list);
      if (over) places.root(el, out, kept);
      // The totals over a limited hierarchy are of the records put out.
      if (!el.tree.only && (el.limit != null || el.share > 0)) kept = out.flatMap((n) => n.rows);
      return { kept, records: out.flatMap((n) => put(n, at)) };
    }
    places.put(el, nodes, list);
    nodes = sorted(nodes, el);
    if (el.having) nodes = nodes.filter((n) => el.having(n.rows, el));
    const most = mostOf(el, nodes.length);
    places.order(nodes, null, most);
    // By a share the totals are of the records put out, by a number — of all of them.
    const kept = (el.share > 0 ? nodes.slice(0, most) : nodes).flatMap((n) => n.rows);
    if (over) places.root(el, nodes, kept);
    if (most != null) nodes = nodes.slice(0, most);
    if (el.hidden) return { kept, records: nodes.flatMap((n) => el.children.flatMap((c) => output(c, n.rows, false, at + 1).records)) };
    return { kept, records: nodes.map((n, i) => { if (el.shown.some((c) => c.own === 'serial')) serial++; number = i + 1; deep = at; inside = 1; return { cells: cells(el, n.rows, el.detail), children: el.children.flatMap((c) => output(c, n.rows, false, at + 1).records) }; }) };
  };
  const result = [];
  for (const el of plan.roots) {
    // The group's own filter: by its totals for a resource, by the records for a field.
    const items = el.filter.filter(dcUsed), byTotal = items.filter((f) => dcFilterFields([f]).some((x) => plan.resource(x.toLowerCase())));
    if (byTotal.some((f) => dcFilterFields([f]).some((x) => !plan.resource(x.toLowerCase())))) dcUnknown();
    const list = all.filter(dcFilterTest(h, items.filter((f) => !byTotal.includes(f)), field));
    if (byTotal.length) { if (el.detail) dcUnknown(); const t = dcFilterTest(h, byTotal, (x, name) => total(name.toLowerCase(), x, el)); el.having = (x) => t(x); }
    const { records, kept } = output(el, list, true);
    // Resources alone have no line of the overall totals (checked in 1C 8.5.4).
    const sums = !el.overall || el.shown.every((c) => plan.resource(c.l)) ? [] : el.shown.filter((c) => plan.resource(c.l));
    const whole = sums.length ? [{ cells: new Map(sums.map((c) => [c.l, kept.length ? total(c.l, kept, null) : m.totals.get(c.l).some((t) => !t.groups.length) ? { k: 'null' } : h.UNDEF])), children: [], total: true }] : [];
    if (sums.length && !['Авто', 'Конец', 'Начало', 'НачалоИКонец', 'Нет'].includes(plan.place)) dcUnknown();
    if (/^Начало/.test(plan.place)) result.push(...whole);
    result.push(...records);
    if (/^(Авто|Конец|НачалоИКонец)$/.test(plan.place)) result.push(...whole);
  }
  return result;
}

// ---------- the objects of the composition ----------
function dcAvailable(h, n) {
  const composer = n.composer && n.composer.dcScheme;
  const model = composer ? dcTry(() => dcModel(h, composer, dcComposerSettings(h, composer, n))) : null;
  return Object.assign(hostRec(h, 'ДоступныеПоляКомпоновкиДанных', DC_AVAILABLE, {}), { model });
}
const DC_AVAILABLE = {
  method(h, rec, l, args) {
    if (l !== 'найтиполе' && l !== 'findfield') return null;
    const name = args[0] && args[0].field != null ? args[0].field : hStr(args[0]);
    if (!rec.model || name == null || name.includes('.')) return null;
    const f = rec.model.fields.get(name.toLowerCase());
    if (!f) return rec.model.sets.some((s) => s.query && s.query.choice) || /^(системныеполя|параметрыданных|systemfields|dataparameters)$/i.test(name) ? null : h.UNDEF;
    return Object.assign(hostRec(h, 'ДоступноеПолеОтбораКомпоновкиДанных', { get: (h2, r, k) => (k === 'поле' || k === 'field' ? dcField(f.path) : (k === 'заголовок' || k === 'title') && f.title ? h2.str(f.title) : null) }, {}), {});
  },
};
// The parameters of the scheme among the settings' own: a composer adds those the settings lack.
function dcComposerSettings(h, schema, n) {
  const items = n.p.data.p.items.items, order = [];
  for (const p of schema.p.params.items) {
    const l = p.p.name.v.toLowerCase();
    let own = items.find((i) => i.p.param.field.toLowerCase() === l);
    if (!own) { own = dcNode('value', n.p.data.p.items); own.p.param = dcParameter(p.p.name.v); own.p.value = p.p.value; }
    order.push(own);
  }
  n.p.data.p.items.items = order;
  n.p.data.full = true;
  return n;
}
const dcSettingsOf = (h, rec) => rec.settings;
const DC_COMPOSER = {
  get: (h, rec, l) => dcTry(() => {
    if (l === 'настройки' || l === 'settings') return dcRec(h, rec.settings);
    if (l === 'пользовательскиенастройки' || l === 'usersettings') return dcRec(h, rec.user);
    if (l === 'фиксированныенастройки' || l === 'fixedsettings') return dcRec(h, rec.fixed);
    return null;
  }),
  method(h, rec, l, args) {
    const fill = (from) => {
      // The settings loaded are a new object: one taken before stays as it was.
      const was = rec.settings;
      dcTouch(h, was);
      if (!from || was.box.lost) { was.box.lost = true; return; }
      rec.settings = dcFresh(from);
      rec.settings.composer = was.composer;
      if (rec.settings.composer.dcScheme) dcComposerSettings(h, rec.settings.composer.dcScheme, rec.settings);
    };
    switch (l) {
      case 'инициализировать': case 'initialize': {
        const x = args[0], scheme = x && x.dcScheme;
        rec.settings.composer = { dcScheme: scheme || null };
        if (scheme) dcComposerSettings(h, scheme, rec.settings);
        return h.UNDEF;
      }
      case 'загрузитьнастройки': case 'loadsettings': fill(args[0] && args[0].dc && args[0].dc.kind === 'settings' ? args[0].dc : null); return h.UNDEF;
      case 'загрузитьфиксированныенастройки': case 'loadfixedsettings': rec.settings.box.unsure = true; return h.UNDEF;
      case 'загрузитьпользовательскиенастройки': case 'loadusersettings': { const u = args[0] && args[0].dc; if (!u || u.kind !== 'user' || u.box.unsure || u.box.lost) rec.settings.box.unsure = true; return h.UNDEF; }
      case 'восстановить': case 'refresh': return h.UNDEF;
      case 'получитьнастройки': case 'getsettings': return dcTry(() => {
        dcOpen(rec.settings);
        const f = rec.fixed.p;
        if (rec.fixed.box.lost || rec.fixed.box.unsure || [f.filter, f.order, f.selection, f.data, f.output].some((n) => n.p.items.items.length) || f.structure.items.length) dcUnknown();
        const copy = dcFresh(rec.settings);
        copy.p.data.full = rec.settings.p.data.full;
        copy.composer = rec.settings.composer;
        return dcRec(h, copy);
      });
      case 'получитьисточникдоступныхнастроек': case 'getavailablesettingssource': return rec.settings.composer.dcScheme ? dcSource(h, rec.settings.composer.dcScheme) : null;
      default: return null;
    }
  },
};
const dcSource = (h, scheme) => Object.assign(hostRec(h, 'ИсточникДоступныхНастроекКомпоновкиДанных', {}, {}), { dcScheme: scheme });
// КомпоновщикМакетаКомпоновкиДанных.
const DC_TEMPLATER = {
  method(h, rec, l, args) {
    if (l !== 'выполнить' && l !== 'execute') return null;
    const scheme = args[0] && args[0].dc, settings = args[1] && args[1].dc;
    const type = args[4];
    const layout = hostRec(h, 'МакетКомпоновкиДанных', { get: (h2, r, k) => (k === 'значенияпараметров' ? null : null), method: () => null }, {});
    const values = type && type.k === 'type' && /^ГенераторМакетаКомпоновкиДанныхДляКоллекцииЗначений$|^DataCompositionValueCollectionTemplateGenerator$/i.test(type.name);
    layout.values = !!values;
    layout.sheet = !hOk(type) || (type.k === 'type' && /^(ГенераторМакетаКомпоновкиДанных|DataCompositionTemplateGenerator)$/i.test(type.name));
    if (scheme && scheme.kind === 'schema' && settings && settings.kind === 'settings') {
      layout.sets = dcTry(() => { const all = (list) => list.flatMap((s) => (s.p.sets ? all(s.p.sets.items) : [s])); return all(dcOpen(scheme).p.sets.items).filter((s) => s.kind === 'setObject').map((s) => s.p.object.v); });
      // The settings and the scheme are taken as they are now.
      if (layout.sheet) layout.sheetPlan = hOk(args[3]) && !args[3].lookXml ? { why: 'макет оформления, переданный объектом' } : dcWhy(() => ({ ...dcSheetPlan(h, dcFresh(scheme), dcWithoutOff(h, scheme, dcFresh(settings))), look: hOk(args[3]) ? args[3].lookXml : null }));
      if (values) layout.plan = dcTry(() => { dcOpen(scheme); dcOpen(settings); return dcPlan(h, dcFresh(scheme), dcWithoutOff(h, scheme, dcFresh(settings))); });
    }
    return layout;
  },
};
const DC_PROCESSOR = {
  method(h, rec, l, args) {
    if (l === 'инициализировать' || l === 'initialize') {
      rec.layout = args[0] && args[0].layout !== undefined ? args[0] : args[0] && args[0].values !== undefined ? args[0] : null;
      rec.external = new Map();
      rec.step = 0;
      const x = args[1];
      if (hOk(x)) { if (x.k === 'struct' && !x.open) for (const [k, f] of x.map) rec.external.set(k, h.force(f.value)); else rec.external = null; }
      if (rec.layout && rec.layout.sets && rec.external) for (const name of rec.layout.sets) if (!rec.external.has(name.toLowerCase())) dcFail(h, `Не найден внешний набор данных "${name}"`);
      if (hOk(args[2])) rec.details = args[2];
      rec.outside = !!(args[3] && args[3].k === 'bool' && args[3].v);
      return h.UNDEF;
    }
    if (l === 'сбросить' || l === 'reset') { rec.step = 0; return h.UNDEF; }
    if (l === 'следующий' || l === 'next') {
      if (h.forked()) return null;
      if (rec.step++) return h.UNDEF;
      return Object.assign(hostRec(h, 'ЭлементРезультатаКомпоновкиДанных', { get: () => null }, {}), { processor: rec });
    }
    return null;
  },
};
// The result of a processor put into a collection of values.
const DC_TO_VALUES = {
  method(h, rec, l, args) {
    const put = (p) => {
      const t = rec.to, plan = p && p.layout ? p.layout.plan : null;
      if (p && p.layout && !p.layout.values && p.layout.sheet) dcFail(h, 'Неизвестный тип макета');
      const records = plan && p.external ? dcTry(() => dcCompose(h, Object.assign(plan, { outside: !!p.outside }), p.external)) : null;
      if (!t) return null;
      if (!records || h.forked()) { h.loseTable(t); return t; }
      h.fillTable(t, plan.columns, records);
      return t;
    };
    switch (l) {
      case 'установитьобъект': case 'setobject': rec.to = args[0] && (args[0].k === 'array' || args[0].isTree) ? args[0] : null; return h.UNDEF;
      case 'вывести': case 'output': { const p = args[0] && args[0].layout !== undefined ? args[0] : null; return p && p.step++ ? rec.to || null : put(p); }
      case 'начатьвывод': case 'beginoutput': return h.UNDEF;
      case 'закончитьвывод': case 'endoutput': return rec.to || h.UNDEF;
      case 'вывестиэлемент': case 'outputitem': put(args[0] && args[0].processor); return h.UNDEF;
      default: return null;
    }
  },
};
const DC_TO_SHEET = {
  method(h, rec, l, args) {
    // Everything the processor has goes out at once; put out again it gives nothing until Сбросить().
    const put = (p) => {
      const doc = (rec.to ||= h.newSheet()), layout = p && p.layout, plan = layout && layout.sheetPlan;
      const why = h.forked() ? 'вывод в невычисленной ветке' : !layout ? 'процессор компоновки без макета' : layout.values ? 'макет для коллекции значений' : !plan ? 'схема или настройки компоновки' : plan.why || (!p.external ? 'внешние наборы данных' : dcWhy(() => h.fillSheet(doc, { ...plan.value, outside: !!p.outside }, p.external)).why);
      if (why) h.loseSheet(doc, why);
      return doc;
    };
    switch (l) {
      case 'установитьдокумент': case 'setdocument': rec.to = args[0] || null; return h.UNDEF;
      case 'вывести': case 'output': { const p = args[0] && args[0].layout !== undefined ? args[0] : null; return p && p.step++ ? rec.to || null : put(p); }
      case 'начатьвывод': case 'beginoutput': return h.UNDEF;
      case 'закончитьвывод': case 'endoutput': return (rec.to ||= h.newSheet());
      case 'вывестиэлемент': case 'outputitem': put(args[0] && args[0].processor); return h.UNDEF;
      default: return null;
    }
  },
};
/** The value a column of such a type starts with (also of those «Новый» refuses): an empty part of the settings; null — not one of them. */
export function dcDefault(h, type) {
  const kind = Object.keys(DC_KINDS).find((k) => DC_KINDS[k].type.toLowerCase() === String(type).toLowerCase());
  return kind ? dcRec(h, dcNode(kind)) : null;
}
/** Новый <объект компоновки>; undefined — not one of them. */
export function dcsNew(h, l, args) {
  switch (l) {
    case 'схемакомпоновкиданных': case 'datacompositionschema': return dcRec(h, dcNode('schema'));
    case 'настройкикомпоновкиданных': case 'datacompositionsettings': return dcRec(h, dcNode('settings'));
    case 'отборкомпоновкиданных': case 'datacompositionfilter': return dcRec(h, dcNode('filter'));
    case 'пользовательскиенастройкикомпоновкиданных': case 'datacompositionusersettings': return dcRec(h, dcNode('user'));
    case 'параметркомпоновкиданных': case 'datacompositionparameter': return hStr(args[0]) == null ? null : dcParameter(args[0].v);
    case 'источникдоступныхнастроеккомпоновкиданных': case 'datacompositionavailablesettingssource': {
      const x = args[0], at = hStr(x) != null ? h.tempValue(x.v) : x;
      return Object.assign(dcSource(h, at && at.dc && at.dc.kind === 'schema' ? at.dc : null), {});
    }
    case 'компоновщикнастроеккомпоновкиданных': case 'datacompositionsettingscomposer': {
      const r = hostRec(h, 'КомпоновщикНастроекКомпоновкиДанных', DC_COMPOSER, {});
      Object.assign(r, { settings: dcNode('settings'), fixed: dcNode('settings'), user: dcNode('user') });
      r.settings.composer = { dcScheme: null };
      return r;
    }
    case 'компоновщикмакетакомпоновкиданных': case 'datacompositiontemplatecomposer': return hostRec(h, 'КомпоновщикМакетаКомпоновкиДанных', DC_TEMPLATER, {});
    case 'процессоркомпоновкиданных': case 'datacompositionprocessor': return Object.assign(hostRec(h, 'ПроцессорКомпоновкиДанных', DC_PROCESSOR, {}), { layout: null });
    case 'процессорвыводарезультатакомпоновкиданныхвколлекциюзначений': case 'datacompositionresultvaluecollectionoutputprocessor': return hostRec(h, 'ПроцессорВыводаРезультатаКомпоновкиДанныхВКоллекциюЗначений', DC_TO_VALUES, {});
    case 'процессорвыводарезультатакомпоновкиданныхвтабличныйдокумент': case 'datacompositionresultspreadsheetdocumentoutputprocessor': return hostRec(h, 'ПроцессорВыводаРезультатаКомпоновкиДанныхВТабличныйДокумент', DC_TO_SHEET, {});
    case 'данныерасшифровкикомпоновкиданных': case 'datacompositiondetailsdata': return hostRec(h, 'ДанныеРасшифровкиКомпоновкиДанных', { get: () => null, method: () => null }, {});
    default: return undefined;
  }
}
