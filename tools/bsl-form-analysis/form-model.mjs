// Minimal Form.xml (Designer format, logform) reader for the analyzer:
// item tree with names/types/parents, attributes, parameters, commands and
// form events. Of an extension form only the part above <BaseForm> is read:
// merged over the configuration's form (form-overlay.mjs) it is the resulting form.

const ITEM_STATE_TAGS = new Set(['Visible', 'Enabled', 'ReadOnly']);
const ITEM_TAGS = new Set([
  'InputField', 'LabelField', 'CheckBoxField', 'RadioButtonField', 'PictureField', 'CalendarField',
  'TextDocumentField', 'SpreadSheetDocumentField', 'HTMLDocumentField', 'ChartField', 'GanttChartField',
  'DendrogramField', 'PeriodField', 'ProgressBarField', 'TrackBarField', 'FormattedDocumentField',
  'GraphicalSchemaField', 'GeographicalSchemaField', 'PlannerField', 'PDFDocumentField', 'RepresentableDocumentField',
  'UsualGroup', 'Pages', 'Page', 'ColumnGroup', 'CommandBar', 'ButtonGroup', 'Popup', 'Button', 'Table',
  'LabelDecoration', 'PictureDecoration', 'ContextMenu', 'AutoCommandBar', 'ExtendedTooltip',
  'SearchStringAddition', 'ViewStatusAddition', 'SearchControlAddition', 'RowActionsPanel', 'SelectedItemsActionsPanel',
]);

// Platform item type (Тип("...")) by XML tag.
export function itemTypeOfTag(tag) {
  if (/Field$/.test(tag)) return 'ПолеФормы';
  if (/Decoration$/.test(tag) || tag === 'ExtendedTooltip') return 'ДекорацияФормы';
  if (tag === 'Button') return 'КнопкаФормы';
  if (tag === 'Table') return 'ТаблицаФормы';
  return 'ГруппаФормы';
}

function attr(tagText, name) {
  const m = new RegExp('\\s' + name + '="([^"]*)"').exec(tagText);
  return m ? m[1] : null;
}

const CHOICE_REFS = { Enum: 'Перечисления', Catalog: 'Справочники', Document: 'Документы', ChartOfCharacteristicTypes: 'ПланыВидовХарактеристик', ChartOfAccounts: 'ПланыСчетов', ChartOfCalculationTypes: 'ПланыВидовРасчета', BusinessProcess: 'БизнесПроцессы', Task: 'Задачи', ExchangePlan: 'ПланыОбмена' };
export const formXmlText = (t) => String(t).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
// A <Value xsi:type="…"> of Form.xml: { ref } | a plain value | { items } | null, not known.
function choiceValue(attrs, inner) {
  const type = (/xsi:type="([^"]*)"/.exec(attrs) || [])[1] || '', raw = formXmlText(inner || '');
  if (/nil="true"/.test(attrs)) return undefined;
  if (type === 'xs:boolean') return raw.trim() === 'true';
  if (type === 'xs:decimal') return Number(raw);
  if (type === 'xs:string') return raw;
  if (type === 'xs:dateTime') return { date: raw.replace(/\D/g, '').slice(0, 14) };
  if (/DesignTimeRef$/.test(type)) {
    const r = /^(\w+)\.([^.]+)\.(?:EnumValue\.)?(.+)$/.exec(raw.trim());
    return r && CHOICE_REFS[r[1]] ? { ref: CHOICE_REFS[r[1]] + '.' + r[2] + '.' + (/^EmptyRef$/i.test(r[3]) ? 'ПустаяСсылка' : r[3]) } : null;
  }
  if (/FixedArray$/.test(type)) {
    const items = [...String(inner).matchAll(/<(v8:)?Value( [^>]*?)?(?:\/>|>((?:(?!<(?:v8:)?Value[ >])[\s\S])*?)<\/(?:v8:)?Value>)/g)].map((m) => {
      // Each item is wrapped into FormChoiceListDesTimeValue with its own Value.
      return /FormChoiceListDesTimeValue/.test(m[2] || '') ? choiceWrapped(m[3] || '') : choiceValue(m[2] || '', m[3]);
    });
    return items.includes(null) ? null : { items };
  }
  return null;
}
const choiceWrapped = (t) => { const m = /<Value( [^>]*?)?(?:\/>|>([\s\S]*)<\/Value>)/.exec(t); return m ? choiceValue(m[1] || '', m[2]) : null; };
/** The choice list, parameters or links of an item by Form.xml: [{ name, value, text, mark, path, change }]. */
export function choiceOfXml(item, tag) {
  const text = item && item.choice && item.choice[tag];
  if (!text) return [];
  const own = (x, name) => { const m = new RegExp('<xr:' + name + '(?: [^>]*)?>([\\s\\S]*?)</xr:' + name + '>').exec(x); return m ? m[1] : ''; };
  if (tag === 'ChoiceParameterLinks') return [...text.matchAll(/<xr:Link>([\s\S]*?)<\/xr:Link>/g)].map((m) => ({ name: formXmlText(own(m[1], 'Name')), path: formXmlText(own(m[1], 'DataPath')), change: own(m[1], 'ValueChange') || 'Clear' }));
  if (tag === 'ChoiceParameters') return [...text.matchAll(/<app:item name="([^"]*)">([\s\S]*?)<\/app:item>/g)].map((m) => ({ name: formXmlText(m[1]), value: choiceWrapped(m[2]) }));
  return [...text.matchAll(/<xr:Item>([\s\S]*?)<\/xr:Item>/g)].map((m) => {
    const shown = /<Presentation>([\s\S]*?)<\/Presentation>/.exec(m[1]) || /<xr:Presentation>([\s\S]*?)<\/xr:Presentation>/.exec(m[1]), ru = shown && (/<v8:lang>ru<\/v8:lang>\s*<v8:content>([\s\S]*?)<\/v8:content>/.exec(shown[1]) || /<v8:content>([\s\S]*?)<\/v8:content>/.exec(shown[1]));
    return { value: choiceWrapped(own(m[1], 'Value')), text: ru ? formXmlText(ru[1]) : '', mark: own(m[1], 'CheckState') === '1' };
  });
}
/** ПолучитьДействие: the event of an item by the name the code gives; its name in Form.xml. */
const ITEM_EVENTS = { приизменении: 'OnChange', началовыбора: 'StartChoice', обработкавыбора: 'ChoiceProcessing', нажатие: 'Click', очистка: 'Clearing', послеудаления: 'AfterDeleteRow', приокончанииредактирования: 'OnEditEnd', автоподбор: 'AutoComplete', обработканавигационнойссылки: 'URLProcessing', выбор: 'Selection', приначалередактирования: 'OnStartEdit', окончаниевводатекста: 'TextEditEnd', передокончаниемредактирования: 'BeforeEditEnd', передудалением: 'BeforeDeleteRow', создание: 'Creating', регулирование: 'Tuning', открытие: 'Opening', передначаломизменения: 'BeforeRowChange', присменестраницы: 'OnCurrentPageChange', приактивизациистроки: 'OnActivateRow', приактивизацииячейки: 'OnActivateCell', приактивизации: 'OnActivate', передначаломдобавления: 'BeforeAddRow', обработказаписинового: 'NewWriteProcessing', перетаскивание: 'Drag', проверкаперетаскивания: 'DragCheck', началоперетаскивания: 'DragStart', окончаниеперетаскивания: 'DragEnd', изменениетекстаредактирования: 'EditTextChange', началовыбораизсписка: 'StartListChoice' };
export const itemEventOf = (name) => ITEM_EVENTS[String(name).toLowerCase()] || Object.values(ITEM_EVENTS).find((x) => x.toLowerCase() === String(name).toLowerCase()) || null;

// The kind of an item as Элемент.Вид gives it, by the tag of Form.xml.
const ITEM_KINDS = { UsualGroup: 'ВидГруппыФормы.ОбычнаяГруппа', Pages: 'ВидГруппыФормы.Страницы', Page: 'ВидГруппыФормы.Страница', ColumnGroup: 'ВидГруппыФормы.ГруппаКолонок', CommandBar: 'ВидГруппыФормы.КоманднаяПанель', AutoCommandBar: 'ВидГруппыФормы.КоманднаяПанель', ButtonGroup: 'ВидГруппыФормы.ГруппаКнопок', Popup: 'ВидГруппыФормы.Подменю', ContextMenu: 'ВидГруппыФормы.КонтекстноеМеню',
  InputField: 'ВидПоляФормы.ПолеВвода', LabelField: 'ВидПоляФормы.ПолеНадписи', CheckBoxField: 'ВидПоляФормы.ПолеФлажка', RadioButtonField: 'ВидПоляФормы.ПолеПереключателя', PictureField: 'ВидПоляФормы.ПолеКартинки', CalendarField: 'ВидПоляФормы.ПолеКалендаря', TextDocumentField: 'ВидПоляФормы.ПолеТекстовогоДокумента', SpreadSheetDocumentField: 'ВидПоляФормы.ПолеТабличногоДокумента', HTMLDocumentField: 'ВидПоляФормы.ПолеHTMLДокумента',
  LabelDecoration: 'ВидДекорацииФормы.Надпись', PictureDecoration: 'ВидДекорацииФормы.Картинка', ExtendedTooltip: 'ВидДекорацииФормы.Надпись' };
export const itemKindOfTag = (tag) => ITEM_KINDS[tag] || null;

// The form's own events by the procedure names the Designer gives their handlers.
const EVENT_PROCEDURES = { OnCreateAtServer: ['ПриСозданииНаСервере', 'OnCreateAtServer'], OnReadAtServer: ['ПриЧтенииНаСервере', 'OnReadAtServer'], OnOpen: ['ПриОткрытии', 'OnOpen'] };

// A procedure named as the handler of a form's event that nothing runs: Form.xml assigns it to no event and
// no code of the module names it (a call, УстановитьДействие). handlers: of parseFormXml; find(lower) -> the
// method or nothing; source: the module's text. [{ event, method }]
export function unassignedHandlers(handlers, find, source) {
  const out = [];
  for (const [event, names] of Object.entries(EVENT_PROCEDURES)) {
    if (handlers.some((h) => h.name === event && !h.owner && !h.command)) continue;
    for (const name of names) {
      const method = find(name.toLowerCase());
      if (!method || handlers.some((h) => String(h.handler || '').trim().toLowerCase() === name.toLowerCase())) continue;
      const code = String(source || '').replace(/\/\/.*$/gm, '');
      if ((code.match(new RegExp('(^|[^\\wа-яё.])' + name + '(?![\\wа-яё])', 'gi')) || []).length > 1) continue;
      out.push({ event, method });
    }
  }
  return out;
}

export function parseFormXml(text) {
  // functionalOptions: the options of form attributes and their columns ('Реквизит' /
  // 'Реквизит.Колонка') and of form commands ('command:Имя'), lower case -> [names];
  // an item's own are item.functionalOptions, with item.dataPath and item.commandName.
  const model = { items: new Map(), root: null, attributes: new Map(), parameters: new Set(), commands: new Set(), events: [], handlers: [], tables: new Set(), tablePaths: new Map(), parameterTypes: new Map(), functionalOptions: new Map() };
  // Additional columns of the sections of an attribute («объект.товары»): name -> first type.
  model.addedColumns = new Map();
  model.columnKinds = new Map();
  model.commandsAt = new Map();
  if (!text) return model;
  const baseAt = text.indexOf('<BaseForm');
  const body = baseAt >= 0 ? text.slice(0, baseAt) : text;
  model.body = body;
  const root = { name: '', tag: 'Form', type: 'Форма', parent: null, children: [], fromXml: true, props: new Map() };
  model.root = root;
  const stack = []; // open element frames: { tag, item }
  const re = /<(\/?)([A-Za-z][\w:.-]*)([^>]*?)(\/?)>/g;
  let section = null; // Attributes | Parameters | Commands | Events
  let depthAtSection = -1;
  let m;
  let lastEvent = null;
  while ((m = re.exec(body))) {
    const [, close, tag, rest, selfClose] = m;
    if (close) {
      const fr = stack.pop();
      if (fr && fr.tag === 'Column' && section === 'Attributes') model.lastColumn = null;
      if (fr && fr.tag === 'AdditionalColumns' && section === 'Attributes') model.lastTable = null;
      if (section && stack.length === depthAtSection) section = null;
      if (fr && fr.tag === 'Event' && lastEvent) {
        lastEvent.handler = body.slice(lastEvent.from, m.index).trim();
        lastEvent = null;
      }
      continue;
    }
    const depth = stack.length;
    // An empty section (<Events/>) opens nothing: the items after it are the form's.
    if (depth === 1 && !selfClose && ['Attributes', 'Parameters', 'Commands', 'Events'].includes(tag)) { section = tag; depthAtSection = depth; }
    // The form's own command bar location (Авто when not written).
    if (depth === 1 && tag === 'CommandBarLocation' && !selfClose) {
      const from = m.index + m[0].length;
      model.commandBarLocation = body.slice(from, body.indexOf('<', from)).trim();
    }
    let item = null;
    if (!section && ITEM_TAGS.has(tag)) {
      const name = attr(rest, 'name');
      if (name) {
        const parentFrame = [...stack].reverse().find((f) => f.item);
        const parent = parentFrame ? parentFrame.item : root;
        item = { name, tag, id: attr(rest, 'id'), type: itemTypeOfTag(tag), parent, children: [], fromXml: true, props: new Map() };
        if (!selfClose) item.from = re.lastIndex;
        parent.children.push(item);
        if (!model.items.has(name.toLowerCase())) model.items.set(name.toLowerCase(), item);
      }
    }
    if (section === 'Attributes' && tag === 'Attribute' && depth === depthAtSection + 1) {
      const name = attr(rest, 'name');
      if (name) model.attributes.set(name.toLowerCase(), { name, main: false });
      model.lastAttribute = name;
    }
    // The whole type of an attribute, with its digits and lengths.
    if (section === 'Attributes' && tag === 'Type' && !selfClose && model.lastAttribute && depth === depthAtSection + 2) { const a = model.attributes.get(model.lastAttribute.toLowerCase()), from = m.index + m[0].length; if (a && !a.typeXml) a.typeXml = body.slice(from, body.indexOf('</Type>', from)); }
    // The attribute's first value type (xs:boolean, cfg:EnumRef.X, ...).
    if (section === 'Attributes' && tag === 'v8:Type' && model.lastAttribute && depth === depthAtSection + 3) {
      const a = model.attributes.get(model.lastAttribute.toLowerCase());
      const from = m.index + m[0].length;
      if (a) {
        const type = body.slice(from, body.indexOf('<', from)).trim();
        if (!a.type) a.type = type;
        (a.types ||= []).push(type);
      }
    }
    if (section === 'Attributes' && tag === 'MainAttribute' && model.lastAttribute) {
      const close2 = body.indexOf('</MainAttribute>', m.index);
      if (/true/.test(body.slice(m.index, close2))) model.attributes.get(model.lastAttribute.toLowerCase()).main = true;
    }
    if (section === 'Parameters' && tag === 'Parameter') { const n = attr(rest, 'name'); if (n) model.parameters.add(n.toLowerCase()); model.lastParameter = n; }
    if (section === 'Parameters' && tag === 'v8:Type' && model.lastParameter && !model.parameterTypes.has(model.lastParameter.toLowerCase())) {
      const from = m.index + m[0].length;
      model.parameterTypes.set(model.lastParameter.toLowerCase(), body.slice(from, body.indexOf('<', from)).trim());
    }
    if (section === 'Commands' && tag === 'Command') { const n = attr(rest, 'name'); if (n) { model.commands.add(n.toLowerCase()); if (!selfClose) model.commandsAt.set(n.toLowerCase(), { tag: 'Command', from: m.index + m[0].length }); } model.lastCommand = n; }
    // A column of a form attribute (a value table): its options and data path.
    // Additional columns of a tabular section of the main attribute (table="Объект.Товары").
    if (section === 'Attributes' && tag === 'AdditionalColumns') model.lastTable = attr(rest, 'table');
    if (section === 'Attributes' && tag === 'Column' && model.lastTable) { model.lastAdded = attr(rest, 'name'); const l = model.lastTable.toLowerCase(); if (!model.addedColumns.has(l)) model.addedColumns.set(l, new Map()); model.addedColumns.get(l).set(model.lastAdded, ''); }
    if (section === 'Attributes' && tag === 'v8:Type' && model.lastTable && model.lastAdded && (model.addedColumns.get(model.lastTable.toLowerCase()) || new Map([[model.lastAdded, '-']])).get(model.lastAdded) === '') {
      const from = m.index + m[0].length;
      model.addedColumns.get(model.lastTable.toLowerCase()).set(model.lastAdded, body.slice(from, body.indexOf('<', from)).trim());
    }
    if (section === 'Attributes' && tag === 'Column' && model.lastAttribute) model.lastColumn = (model.lastTable ? model.lastTable.slice(model.lastAttribute.length + 1) + '.' : '') + attr(rest, 'name');
    if (section === 'Attributes' && tag === 'Attribute' && depth === depthAtSection + 1) model.lastColumn = null;
    // The columns of a value table attribute (Attribute > Columns > Column > Type > v8:Type): name -> first type.
    if (section === 'Attributes' && tag === 'Column' && model.lastAttribute && !model.lastTable && depth === depthAtSection + 3) {
      const a = model.attributes.get(model.lastAttribute.toLowerCase());
      if (a) (a.columns ||= new Map()).set(attr(rest, 'name'), '');
    }
    if (section === 'Attributes' && tag === 'v8:Type' && model.lastAttribute && model.lastColumn && !model.lastTable && depth === depthAtSection + 5) {
      const a = model.attributes.get(model.lastAttribute.toLowerCase());
      const from = m.index + m[0].length;
      if (a && a.columns && a.columns.get(model.lastColumn) === '') a.columns.set(model.lastColumn, body.slice(from, body.indexOf('<', from)).trim());
    }
    // Every type of a column, of an attribute's table and of an added one: 'таблица.колонка' -> types.
    if (section === 'Attributes' && tag === 'v8:Type' && model.lastAttribute && model.lastColumn) {
      const from = m.index + m[0].length, key = (model.lastAttribute + '.' + model.lastColumn).toLowerCase();
      if (!model.columnKinds.has(key)) model.columnKinds.set(key, []);
      model.columnKinds.get(key).push(body.slice(from, body.indexOf('<', from)).trim());
    }
    // Functional options: of the item, the attribute (or its column) or the command they are written in.
    if (tag === 'FunctionalOptions' && !selfClose) {
      const end = body.indexOf('</FunctionalOptions>', m.index);
      const names = [...body.slice(m.index, end).matchAll(/<Item>\s*FunctionalOption\.([^<\s]+)\s*<\/Item>/g)].map((x) => x[1]);
      if (names.length) {
        if (!section) { const fr = [...stack].reverse().find((f) => f.item); if (fr) fr.item.functionalOptions = names; }
        else if (section === 'Attributes' && model.lastAttribute) model.functionalOptions.set((model.lastAttribute + (model.lastColumn ? '.' + model.lastColumn : '')).toLowerCase(), names);
        else if (section === 'Commands' && model.lastCommand) model.functionalOptions.set('command:' + model.lastCommand.toLowerCase(), names);
      }
    }
    // An item's data path and command, for the options of what it shows.
    if (!section && (tag === 'DataPath' || tag === 'CommandName') && !selfClose && stack.length && stack[stack.length - 1].item) {
      const from = m.index + m[0].length;
      stack[stack.length - 1].item[tag === 'DataPath' ? 'dataPath' : 'commandName'] = body.slice(from, body.indexOf('<', from)).trim();
    }
    // An item's own Visible/Enabled/ReadOnly: what the code reads before it sets them.
    if (!section && ITEM_STATE_TAGS.has(tag) && !selfClose && stack.length && stack[stack.length - 1].item) {
      const from = m.index + m[0].length;
      (stack[stack.length - 1].item.state ||= {})[tag] = body.slice(from, body.indexOf('<', from)).trim() === 'true';
    }
    // A dynamic list: the query, the main table and whether the query is its own (Settings of the attribute).
    if (section === 'Attributes' && /^(QueryText|MainTable|ManualQuery)$/.test(tag) && !selfClose && model.lastAttribute) {
      const from = m.index + m[0].length, a = model.attributes.get(model.lastAttribute.toLowerCase());
      if (a) (a.list ||= {})[tag] = body.slice(from, body.indexOf('</' + tag + '>', from));
    }
    // The choice list and the choice parameters an item is given in Form.xml: their text, read when the code asks (choiceOfXml).
    if (!section && /^(ChoiceList|ChoiceParameters|ChoiceParameterLinks)$/.test(tag) && !selfClose && stack.length && stack[stack.length - 1].item) {
      const from = m.index + m[0].length, to = body.indexOf('</' + tag + '>', from);
      if (to > 0) (stack[stack.length - 1].item.choice ||= {})[tag] = body.slice(from, to);
    }
    if (section === 'Events' && tag === 'Event' && !selfClose) {
      lastEvent = { name: attr(rest, 'name'), callType: attr(rest, 'callType'), from: m.index + m[0].length };
      model.events.push(lastEvent);
      model.handlers.push(lastEvent);
    }
    // handlers: every procedure the form names — its events', its items' (owner) and its commands'
    // actions (command) — for the static check: { name, owner, command, callType, from, handler }.
    if (!section && tag === 'Event' && !selfClose) {
      const ownerFrame = [...stack].reverse().find((f) => f.item);
      lastEvent = { name: attr(rest, 'name'), callType: attr(rest, 'callType'), owner: ownerFrame ? ownerFrame.item.name : '', from: m.index + m[0].length };
      model.handlers.push(lastEvent);
    }
    if (section === 'Commands' && tag === 'Action' && !selfClose && model.lastCommand) {
      const from = m.index + m[0].length;
      model.handlers.push({ name: 'Action', command: model.lastCommand, callType: attr(rest, 'callType'), from, handler: body.slice(from, body.indexOf('<', from)).trim() });
    }
    // A table's data path (Объект.Товары): a collection, empty in a new object.
    if (!section && tag === 'DataPath' && !selfClose && stack.length && stack[stack.length - 1].item && stack[stack.length - 1].item.tag === 'Table') {
      const from = m.index + m[0].length;
      const tablePath = body.slice(from, body.indexOf('<', from)).trim();
      model.tables.add(tablePath.toLowerCase());
      model.tablePaths.set(stack[stack.length - 1].item.name.toLowerCase(), tablePath);
    }
    // A table's own placement of its search string, view status and search control.
    if (!section && /^(SearchStringLocation|ViewStatusLocation|SearchControlLocation)$/.test(tag) && stack.length && stack[stack.length - 1].item && stack[stack.length - 1].item.tag === 'Table') {
      stack[stack.length - 1].item.additionsPlaced = true;
    }
    if (!selfClose) stack.push({ tag, item });
  }
  // The search additions of a table of the object's tabular section are not
  // shown when the table leaves their placement automatic (seen live: AT
  // documents and catalogs, 1C 8.3.27); a dynamic list shows them.
  for (const item of model.items.values()) {
    if (!/^(SearchStringAddition|ViewStatusAddition|SearchControlAddition)$/.test(item.tag)) continue;
    const table = item.parent;
    if (!table || table.tag !== 'Table' || table.additionsPlaced || !/^Объект\./i.test(table.dataPath || '')) continue;
    const state = (item.state ||= {});
    if (state.Visible === undefined) state.Visible = false;
  }
  delete model.lastAttribute;
  delete model.lastParameter;
  delete model.lastCommand;
  delete model.lastColumn;
  delete model.lastTable;
  return model;
}
