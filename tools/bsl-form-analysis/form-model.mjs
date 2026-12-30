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
  if (!text) return model;
  const baseAt = text.indexOf('<BaseForm');
  const body = baseAt >= 0 ? text.slice(0, baseAt) : text;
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
        parent.children.push(item);
        if (!model.items.has(name.toLowerCase())) model.items.set(name.toLowerCase(), item);
      }
    }
    if (section === 'Attributes' && tag === 'Attribute' && depth === depthAtSection + 1) {
      const name = attr(rest, 'name');
      if (name) model.attributes.set(name.toLowerCase(), { name, main: false });
      model.lastAttribute = name;
    }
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
    if (section === 'Commands' && tag === 'Command') { const n = attr(rest, 'name'); if (n) model.commands.add(n.toLowerCase()); model.lastCommand = n; }
    // A column of a form attribute (a value table): its options and data path.
    // Additional columns of a tabular section of the main attribute (table="Объект.Товары").
    if (section === 'Attributes' && tag === 'AdditionalColumns') model.lastTable = attr(rest, 'table');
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
