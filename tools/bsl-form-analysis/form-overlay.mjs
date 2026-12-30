import { canonRef, numberText, UNKNOWN_VALUE } from './mocks.mjs';
// A form item's properties and their system enumerations as the code names them (window.BslFormItemNames), a script derived from 1C's help.
import '../../packages/1c-preview-core/browser/bsl-form-item-names.js';
// Overlay of the analysis onto Form.xml for the preview.
//   mode 'xml'  - the form as written plus its own conditional appearance,
//                 evaluated for an empty new object;
//   mode 'code' - the resulting form of the extensions plus what the creation
//                 code does (report effects) and the code's conditional
//                 appearance.
// The result is a patched Form.xml (the renderer stays XML-driven) and marks:
// item id -> { origin, conditional, notes } for an overlay layer. Structural
// effects (new items, moves, attributes, commands) are applied whatever their
// condition and marked conditional; property changes are applied only when
// unconditional and known, otherwise they are listed in the item's notes.

// ---------- minimal XML tree (lossless for what it does not touch) ----------
export function parseXml(text, locations = false) {
  const root = { type: 'doc', children: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|[^<]+/g;
  let m;
  while ((m = re.exec(text))) {
    const top = stack[stack.length - 1];
    const s = m[0];
    if (m[1]) {
      if (stack.length > 1) {
        const el = stack.pop();
        if (locations) { el.close = m.index; el.end = re.lastIndex; }
      }
      continue;
    }
    if (m[2]) {
      const el = { type: 'el', name: m[2], attrs: [], children: [] };
      const ar = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
      let a;
      while ((a = ar.exec(m[3]))) el.attrs.push([a[1], a[3] != null ? a[3] : a[4]]);
      if (locations) Object.assign(el, { start: m.index, open: re.lastIndex, close: re.lastIndex, end: re.lastIndex });
      top.children.push(el);
      if (!m[4]) stack.push(el);
      continue;
    }
    top.children.push({ type: s[0] === '<' ? 'raw' : 'text', value: s });
  }
  return root;
}

export function serializeXml(node) {
  if (node.type === 'doc') return node.children.map(serializeXml).join('');
  if (node.type !== 'el') return node.value;
  const attrs = node.attrs.map(([k, v]) => ' ' + k + '="' + v + '"').join('');
  if (!node.children.length) return '<' + node.name + attrs + '/>';
  return '<' + node.name + attrs + '>' + node.children.map(serializeXml).join('') + '</' + node.name + '>';
}

const els = (node, name) => node.children.filter((c) => c.type === 'el' && (!name || c.name === name));
const el1 = (node, name) => node.children.find((c) => c.type === 'el' && c.name === name) || null;
const attrOf = (node, name) => { const a = node.attrs.find(([k]) => k === name); return a ? a[1] : null; };
const textOf = (node) => (node ? node.children.map((c) => (c.type === 'text' ? c.value : c.type === 'el' ? textOf(c) : '')).join('') : '');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function formRoot(doc) { return els(doc).find((e) => e.name === 'Form') || null; }

// Items of the resulting form (not of the BaseForm snapshot), by lower-case name.
function indexItems(form) {
  const map = new Map();
  let maxId = 0;
  (function walk(node, parent, inTable) {
    for (const c of els(node)) {
      if (c.name === 'BaseForm' || c.name === 'Attributes' || c.name === 'Commands' || c.name === 'Parameters') continue;
      const name = attrOf(c, 'name');
      const id = Number(attrOf(c, 'id'));
      if (Number.isFinite(id) && id > maxId) maxId = id;
      if (name && attrOf(c, 'id') != null) {
        map.set(name.toLowerCase(), { node: c, parent, inTable });
        walk(c, c, inTable || c.name === 'Table');
      } else walk(c, parent, inTable);
    }
  })(form, form, false);
  return { map, maxId };
}

// ---------- the resulting form of an extension ----------
// An extension's Form.xml keeps only what it adopted or changed against its
// own <BaseForm> snapshot: inherited properties, the configuration's event
// handlers, attributes and items it never touched are omitted. The resulting
// form is merged three ways, as the platform does: a value the extension
// changed against its snapshot wins, otherwise the current configuration's
// value; what only the configuration has is taken from it. The result is a
// standalone Form.xml without BaseForm, comparable with the configuration's.
const isItem = (n) => n.type === 'el' && attrOf(n, 'name') != null && attrOf(n, 'id') != null;
const isProp = (n) => n.type === 'el' && !isItem(n) && n.name !== 'ChildItems' && n.name !== 'Events';
const clone = (n) => JSON.parse(JSON.stringify(n));
// Canonical text of a value: whitespace between tags and the order of the
// languages of a multilingual string (<v8:item>) do not matter.
const flat = (n) => {
  if (n.type !== 'el') return n.type === 'text' ? n.value.trim() : n.value;
  let kids = n.children.filter((c) => c.type !== 'text' || c.value.trim()).map(flat);
  if (n.children.some((c) => c.type === 'el') && n.children.every((c) => c.type !== 'el' || c.name === 'v8:item')) kids = kids.sort();
  return '<' + n.name + n.attrs.map(([k, v]) => ' ' + k + '="' + v + '"').join('') + '>' + kids.join('') + '</' + n.name + '>';
};
const same = (a, b) => flat(a) === flat(b);
// A choice list the extension only reordered is not its change: the
// configuration's order stays (seen in 1C: base «Сотрудник, Банк» over an
// extension's «Банк, Сотрудник»).
const sameItems = (a, b) => {
  const items = (n) => n.children.filter((c) => c.type === 'el').map(flat).sort().join('|');
  return items(a) === items(b);
};
const sameProp = (a, b) => same(a, b) || (a.name === 'ChoiceList' && sameItems(a, b));
const SECTIONS = ['Attributes', 'Commands', 'Parameters', 'BaseForm'];

function insertBefore(parent, node, before) {
  const at = before ? parent.children.indexOf(before) : -1;
  if (at < 0) parent.children.push(node); else parent.children.splice(at, 0, node);
}

function mergeProps(ext, snap, base, skip) {
  const anchor = ext.children.find((c) => c.type === 'el' && (isItem(c) || c.name === 'ChildItems' || c.name === 'Events')) || null;
  for (const p of base.children) {
    if (!isProp(p) || (skip && skip.includes(p.name))) continue;
    const mine = el1(ext, p.name);
    const was = snap && el1(snap, p.name);
    if (!mine) { if (!was) insertBefore(ext, clone(p), anchor); continue; }   // removed by the extension when only the snapshot has it
    if (was && sameProp(mine, was)) ext.children[ext.children.indexOf(mine)] = clone(p);
  }
  // A property the configuration dropped since (back to its default, which
  // Form.xml does not write) goes unless the extension changed it.
  for (const mine of ext.children.filter(isProp)) {
    if ((skip && skip.includes(mine.name)) || el1(base, mine.name)) continue;
    const was = snap && el1(snap, mine.name);
    if (was && same(mine, was)) ext.children.splice(ext.children.indexOf(mine), 1);
  }
  const baseEvents = el1(base, 'Events');
  const key = (e) => attrOf(e, 'name') + '|' + (attrOf(e, 'callType') || '');
  const baseByKey = new Map(baseEvents ? els(baseEvents, 'Event').map((e) => [key(e), e]) : []);
  let events = el1(ext, 'Events');
  // An event the extension kept as its snapshot had it follows the
  // configuration: its new handler, or none.
  const snapEvents = snap && el1(snap, 'Events');
  if (events && snapEvents) {
    const snapByKey = new Map(els(snapEvents, 'Event').map((e) => [key(e), e]));
    for (const e of els(events, 'Event')) {
      const s = snapByKey.get(key(e));
      if (!s || !same(e, s)) continue;
      const b = baseByKey.get(key(e));
      if (b) events.children[events.children.indexOf(e)] = clone(b);
      else events.children.splice(events.children.indexOf(e), 1);
    }
  }
  if (!baseEvents) return;
  if (!events) { events = { type: 'el', name: 'Events', attrs: [], children: [] }; insertBefore(ext, events, el1(ext, 'ChildItems')); }
  const have = new Set(els(events, 'Event').map(key));
  for (const e of els(baseEvents, 'Event')) if (!have.has(key(e))) events.children.push(clone(e));
}

// Attributes, commands, parameters and columns: by name, which 1C compares
// without case. What the configuration dropped since the snapshot goes; what
// it added comes with an id of its own.
function mergeNamed(extForm, snapForm, baseForm, section, child) {
  const baseList = el1(baseForm, section);
  if (!baseList) return;
  let list = el1(extForm, section);
  if (!list) { list = { type: 'el', name: section, attrs: [], children: [] }; extForm.children.push(list); }
  const snapList = snapForm && el1(snapForm, section);
  const nameOf = (n) => String(attrOf(n, 'name') || '').toLowerCase();
  const find = (parent, name) => (parent ? els(parent, child).find((c) => nameOf(c) === name) : null);
  for (const mine of els(list, child)) {
    const name = nameOf(mine);
    if (!find(baseList, name) && find(snapList, name)) list.children.splice(list.children.indexOf(mine), 1);
  }
  const ids = new Set(els(list, child).map((c) => Number(attrOf(c, 'id'))).filter(Number.isFinite));
  let next = Math.max(0, ...ids);
  for (const b of els(baseList, child)) {
    const name = nameOf(b);
    const mine = find(list, name);
    if (!mine) {
      const copy = clone(b);
      const id = copy.attrs.find(([k]) => k === 'id');
      if (id && ids.has(Number(id[1]))) id[1] = String(++next);
      if (id) ids.add(Number(id[1]));
      list.children.push(copy);
      continue;
    }
    const was = find(snapList, name);
    mergeProps(mine, was, b, ['Columns']);
    const cols = el1(b, 'Columns');
    if (cols) mergeNamed(mine, was, b, 'Columns', 'Column');
  }
}

const AUX_ITEMS = new Set(['ExtendedTooltip', 'ContextMenu', 'AutoCommandBar', 'SearchStringAddition', 'ViewStatusAddition', 'SearchControlAddition']);

export function mergeExtensionForm(extXml, baseXml) {
  const doc = parseXml(extXml);
  const form = formRoot(doc);
  const snap = form && el1(form, 'BaseForm');
  const base = baseXml ? formRoot(parseXml(baseXml)) : null;
  if (!form || !snap || !base) return extXml;
  const mine = indexItems(form);
  const was = indexItems(snap).map;
  const theirs = indexItems(base).map;
  // Items the configuration had when the extension adopted the form and has
  // removed since are gone from the resulting form, unless the extension put
  // its own items inside them.
  for (const [key, it] of [...mine.map]) {
    if (!was.has(key) || theirs.has(key) || !mine.map.has(key)) continue;
    // Tooltips, context menus and the like the extension may name in English.
    const innerMap = indexItems(it.node).map;
    const inner = [...innerMap.keys()];
    if (inner.some((k) => !was.has(k) && !AUX_ITEMS.has(innerMap.get(k).node.name))) continue;
    const parent = (function find(n) { for (const c of els(n)) { if (c === it.node) return n; const p = find(c); if (p) return p; } return null; })(it.parent);
    if (!parent) continue;
    parent.children.splice(parent.children.indexOf(it.node), 1);
    for (const k of [key, ...inner]) mine.map.delete(k);
  }
  mergeProps(form, snap, base, SECTIONS.concat(['ChildItems', 'AutoCommandBar']));
  for (const [key, it] of mine.map) {
    const b = theirs.get(key);
    if (b && (b.node.name === it.node.name || (/Field$/.test(b.node.name) && /Field$/.test(it.node.name)))) mergeProps(it.node, was.get(key) && was.get(key).node, b.node);
  }
  // Items only the configuration has, under a parent the extension has too.
  const used = new Set([...mine.map.values()].map((it) => Number(attrOf(it.node, 'id'))));
  let next = mine.maxId;
  const adopted = new Set(); // the extension's own nodes moved into a copied subtree keep their ids
  const renumber = (node) => {
    if (adopted.has(node)) return;
    if (isItem(node)) {
      const id = Number(attrOf(node, 'id'));
      if (used.has(id)) { const a = node.attrs.find(([k]) => k === 'id'); a[1] = String(++next); }
      used.add(Number(attrOf(node, 'id')));
    }
    for (const c of node.children) if (c.type === 'el') renumber(c);
  };
  // A subtree only the configuration has may hold items the extension has
  // too: one the extension left where its snapshot had it moves here, as the
  // configuration placed it; one the extension moved stays where it put it.
  const parentName = (entry) => (entry && entry.parent ? attrOf(entry.parent, 'name') : null);
  function adoptKnown(node) {
    const kids = el1(node, 'ChildItems');
    if (!kids) return;
    for (let i = 0; i < kids.children.length; i++) {
      const c = kids.children[i];
      if (!isItem(c)) continue;
      const key = attrOf(c, 'name').toLowerCase();
      const have = mine.map.get(key);
      if (!have) { adoptKnown(c); continue; }
      if (parentName(have) === parentName(was.get(key))) {
        const from = have.parent && el1(have.parent, 'ChildItems');
        if (from && from.children.includes(have.node)) from.children.splice(from.children.indexOf(have.node), 1);
        kids.children[i] = have.node;
        have.parent = node;
        adopted.add(have.node);
      } else { kids.children.splice(i, 1); i--; }
    }
  }
  (function walk(baseParent, extParent) {
    // An element's own command bar, context menu and the like: the extension
    // may name them in English (…ExtendedTooltip for …РасширеннаяПодсказка),
    // so they are matched by kind; their buttons are walked too.
    for (const c of els(baseParent)) {
      if (!isItem(c)) continue;
      const twin = els(extParent).find((e) => isItem(e) && e.name === c.name);
      if (twin) walk(c, twin);
    }
    const baseKids = el1(baseParent, 'ChildItems');
    if (!baseKids) return;
    let kids = el1(extParent, 'ChildItems');
    let prev = null;
    for (const c of els(baseKids)) {
      if (!isItem(c)) continue;
      const key = attrOf(c, 'name').toLowerCase();
      const have = mine.map.get(key);
      if (!kids) { kids = { type: 'el', name: 'ChildItems', attrs: [], children: [] }; extParent.children.push(kids); }
      if (have) {
        // The configuration moved an item the extension left where its snapshot had it.
        if (have.parent !== extParent && parentName(have) === parentName(was.get(key))) {
          const from = have.parent && el1(have.parent, 'ChildItems');
          if (from && from.children.includes(have.node)) from.children.splice(from.children.indexOf(have.node), 1);
          const after = prev && kids.children.indexOf(prev) >= 0 ? kids.children[kids.children.indexOf(prev) + 1] : kids.children.find((n) => n.type === 'el') || null;
          insertBefore(kids, have.node, after || null);
          have.parent = extParent;
        }
        // An item the extension moved elsewhere is no anchor here.
        if (kids.children.includes(have.node)) prev = have.node;
        walk(c, have.node);
        continue;
      }
      const copy = clone(c);
      adoptKnown(copy);
      renumber(copy);
      const after = prev && kids.children.indexOf(prev) >= 0 ? kids.children[kids.children.indexOf(prev) + 1] : kids.children.find((n) => n.type === 'el') || null;
      insertBefore(kids, copy, after || null);
      prev = copy;
    }
  })(base, form);
  for (const [section, child] of [['Attributes', 'Attribute'], ['Commands', 'Command'], ['Parameters', 'Parameter']]) mergeNamed(form, snap, base, section, child);
  form.children.splice(form.children.indexOf(snap), 1);
  return serializeXml(doc);
}

// The lower-case names of a form's attributes or commands.
function formMemberNames(text, section, child) {
  const form = formRoot(parseXml(text));
  const sec = form && el1(form, section);
  return new Set(sec ? els(sec, child).map((a) => String(attrOf(a, 'name') || '').toLowerCase()) : []);
}

// The resulting form of all extensions in turn (each merged three ways over
// the previous result) and what each one did: items it added, properties and
// events it changed, form attributes it added (attributes: lower-case name ->
// extension), the event handlers each one set (events: item lower-case name ->
// [{ ext, event, callType, handler }]) and the form's procedures its module
// intercepts (handlers: item lower-case name -> [{ ext, proc, kind }]).
// ext.module: the extension's form module, optional.
export function mergeExtensions(baseXml, exts) {
  let list = (exts || []).filter((e) => e && e.text);
  let xml = baseXml;
  // A form only an extension has: that extension's form is the base.
  if (!xml && list.length) { xml = list[0].text; list = list.slice(1); }
  const added = new Map();
  const changed = new Map();
  const attributes = new Map();
  const commands = new Map();
  const itemsOf = (text) => indexItems(formRoot(parseXml(text)) || { children: [] }).map;
  const attributesOf = (text) => formMemberNames(text, 'Attributes', 'Attribute');
  const commandsOf = (text) => formMemberNames(text, 'Commands', 'Command');
  const events = new Map();
  const eventsOf = (node) => { const ev = el1(node, 'Events'); return ev ? els(ev, 'Event') : []; };
  const eventKey = (e) => attrOf(e, 'name') + '|' + (attrOf(e, 'callType') || '') + '|' + textOf(e).trim().toLowerCase();
  for (const ext of list) {
    if (!ext || !ext.text) continue;
    const before = itemsOf(xml);
    const beforeAttrs = attributesOf(xml);
    const beforeCommands = commandsOf(xml);
    const next = mergeExtensionForm(ext.text, xml);
    for (const [lname, it] of itemsOf(next)) {
      const was = before.get(lname);
      // The handlers this extension set: of an item it added, all of them.
      const had = new Set(was ? eventsOf(was.node).map(eventKey) : []);
      const own = eventsOf(it.node).filter((e) => textOf(e).trim() && !had.has(eventKey(e)))
        .map((e) => ({ ext: ext.name, event: attrOf(e, 'name'), callType: attrOf(e, 'callType') || '', handler: textOf(e).trim() }));
      if (own.length) events.set(lname, (events.get(lname) || []).concat(own));
      if (!was) { if (!added.has(lname)) added.set(lname, ext.name); continue; }
      // Events the extension only added handlers to are listed as its handlers.
      const props = changedProps(was.node, it.node).filter((p) => p !== 'Events'
        || eventsOf(was.node).some((e) => !eventsOf(it.node).some((x) => eventKey(x) === eventKey(e))));
      if (props.length) changed.set(lname, (changed.get(lname) || []).concat([{ ext: ext.name, props }]));
    }
    for (const a of attributesOf(next)) if (a && !beforeAttrs.has(a) && !attributes.has(a)) attributes.set(a, ext.name);
    for (const c of commandsOf(next)) if (c && !beforeCommands.has(c) && !commands.has(c)) commands.set(c, ext.name);
    xml = next;
  }
  // A form only an extension has: its own module intercepts nothing of the configuration.
  const hooks = (baseXml ? list : []).flatMap((e) => interceptorsOf(e.module).map((h) => ({ ...h, ext: e.name })));
  return { xml, added, changed, attributes, commands, events, handlers: interceptedItems(xml, hooks) };
}

// &Перед/&После/&Вместо/&ИзменениеИКонтроль("Процедура") of a module's text:
// [{ proc (lower case), name, kind }].
const INTERCEPT_KINDS = { 'перед': 'Перед', 'before': 'Перед', 'после': 'После', 'after': 'После', 'вместо': 'Вместо', 'around': 'Вместо', 'изменениеиконтроль': 'ИзменениеИКонтроль', 'changeandvalidate': 'ИзменениеИКонтроль' };
export function interceptorsOf(module) {
  const out = [];
  const text = String(module || '').replace(/\/\/[^\n]*/g, '');
  for (const m of text.matchAll(/&\s*([A-Za-zА-Яа-яЁё]+)\s*\(\s*"([^"]+)"\s*\)/g)) {
    const kind = INTERCEPT_KINDS[m[1].toLowerCase()];
    if (kind) out.push({ proc: m[2].trim().toLowerCase(), name: m[2].trim(), kind });
  }
  return out;
}

// The items whose event handlers, or whose command's action, the hooks intercept.
function interceptedItems(xml, hooks) {
  const result = new Map();
  if (!hooks.length) return result;
  const form = formRoot(parseXml(xml));
  if (!form) return result;
  const byProc = new Map();
  for (const h of hooks) byProc.set(h.proc, (byProc.get(h.proc) || []).concat([h]));
  const commands = new Map(); // command lower-case name -> its actions
  const cmds = el1(form, 'Commands');
  if (cmds) for (const c of els(cmds, 'Command')) commands.set(String(attrOf(c, 'name') || '').toLowerCase(), els(c, 'Action').map((a) => textOf(a).trim()));
  for (const [lname, it] of indexItems(form).map) {
    const procs = [];
    const events = el1(it.node, 'Events');
    if (events) for (const e of els(events, 'Event')) procs.push(textOf(e).trim());
    const cmd = /^Form\.Command\.(.+)$/.exec(textOf(el1(it.node, 'CommandName')).trim());
    if (cmd) procs.push(...(commands.get(cmd[1].toLowerCase()) || []));
    const found = [];
    for (const p of procs) for (const h of byProc.get(p.toLowerCase()) || []) if (!found.includes(h)) found.push(h);
    if (found.length) result.set(lname, found.map((h) => ({ ext: h.ext, proc: h.name, kind: h.kind })));
  }
  return result;
}

function changedProps(a, b) {
  const names = new Set();
  for (const n of [...a.children, ...b.children]) if (isProp(n) || (n.type === 'el' && n.name === 'Events')) names.add(n.name);
  return [...names].filter((name) => { const x = el1(a, name), y = el1(b, name); return !x || !y || !same(x, y); });
}

// ---------- values ----------
// A reference of the data set (Справочники.Номенклатура.Кабель) shows its name, the last part.
const REF_PREFIX = /^(Перечисления?|Справочники?|Документы?|ПланыВидовХарактеристик|ПланВидовХарактеристик|ПланыСчетов|ПланСчетов|ПланыВидовРасчета|ПланВидовРасчета|ПланыОбмена|ПланОбмена|БизнесПроцессы|БизнесПроцесс|Задачи|Задача)\.[^.]+\./;
// An enumeration value shows as its default synonym (НеТребуется -> Не требуется);
// an empty date shows as an empty field, as in 1C.
const ENUM_PREFIX = /^Перечисления?\.[^.]+\./;
const enumSynonymText = (name) => name
  .replace(/(\p{Lu})(?=\p{Lu}\p{Ll})|(\p{Ll})(?=\p{Lu})/gu, '$1$2 ')
  .replace(/ (\p{Lu})(?=\p{Ll})/gu, (m, a) => ' ' + a.toLowerCase());
const stateText = (v) => (v == null || v === '<пусто>' ? '' : typeof v === 'boolean' ? (v ? 'Да' : 'Нет') : typeof v === 'number' ? numberText(v) : v === '<заполнено>' ? '' : v === UNKNOWN_VALUE ? '?'
  : /^01\.01\.0001(?: 0:00:00)?$/.test(String(v)) ? ''
  : ENUM_PREFIX.test(String(v)) ? enumSynonymText(String(v).replace(ENUM_PREFIX, '')) : String(v).replace(REF_PREFIX, ''));
// Event names of УстановитьДействие as Form.xml writes them.
const EVENT_EN = { 'приизменении': 'OnChange', 'началовыбора': 'StartChoice', 'нажатие': 'Click', 'выбор': 'Selection',
  'обработкавыбора': 'ChoiceProcessing', 'автоподбор': 'AutoComplete', 'очистка': 'Clearing', 'открытие': 'Opening',
  'окончаниевводатекста': 'TextEditEnd', 'изменениетекстаредактирования': 'EditTextChange', 'регулирование': 'Tuning',
  'приактивизациистроки': 'OnActivateRow', 'приактивизацииполя': 'OnActivateField', 'приактивизацииячейки': 'OnActivateCell',
  'передначаломдобавления': 'BeforeAddRow', 'передначаломизменения': 'BeforeRowChange', 'передудалением': 'BeforeDeleteRow',
  'послеудаления': 'AfterDeleteRow', 'приначалередактирования': 'OnStartEdit', 'приокончаниредактирования': 'OnEditEnd',
  'приокончанииредактирования': 'OnEditEnd', 'присменестраницы': 'OnCurrentPageChange', 'обработканавигационнойссылки': 'URLProcessing',
  'обработкаоповещения': 'NotificationProcessing', 'приполучениистроки': 'OnGetDataAtServer' };
const unquote = (s) => { const t = String(s == null ? '' : s).trim(); if (!/^"/.test(t)) return /^⟨/.test(t) ? '' : t; try { return JSON.parse(t); } catch { return t.slice(1, -1); } };
const ENUMS = {
  'видполяформы': { 'полеввода': 'InputField', 'поленадписи': 'LabelField', 'полефлажка': 'CheckBoxField', 'полепереключателя': 'RadioButtonField',
    'полекартинки': 'PictureField', 'полекалендаря': 'CalendarField', 'полетабличногодокумента': 'SpreadSheetDocumentField',
    'полетекстовогодокумента': 'TextDocumentField', 'полеhtmlдокумента': 'HTMLDocumentField', 'полеиндикатора': 'ProgressBarField',
    'полеполосырегулирования': 'TrackBarField', 'полеформатированногодокумента': 'FormattedDocumentField', 'полепериода': 'PeriodField' },
  'видгруппыформы': { 'обычнаягруппа': 'UsualGroup', 'страницы': 'Pages', 'страница': 'Page', 'группаколонок': 'ColumnGroup',
    'команднаяпанель': 'CommandBar', 'группакнопок': 'ButtonGroup', 'подменю': 'Popup', 'контекстноеменю': 'ContextMenu' },
  'виддекорацииформы': { 'надпись': 'LabelDecoration', 'картинка': 'PictureDecoration' },
  'группировкаподчиненныхэлементовформы': { 'вертикальная': 'Vertical', 'горизонтальная': 'Horizontal', 'горизонтальнаявсегда': 'AlwaysHorizontal', 'горизонтальнаяесливозможно': 'HorizontalIfPossible' },
  'отображениеобычнойгруппы': { 'нет': 'None', 'обычноевыделение': 'NormalSeparation', 'сильноевыделение': 'StrongSeparation', 'слабоевыделение': 'WeakSeparation', 'линия': 'Line', 'отступ': 'Margin' },
  'положениезаголовкаэлементаформы': { 'авто': 'Auto', 'лево': 'Left', 'право': 'Right', 'верх': 'Top', 'низ': 'Bottom', 'нет': 'None' },
  'горизонтальноеположениеэлемента': { 'авто': 'Auto', 'лево': 'Left', 'центр': 'Center', 'право': 'Right' },
  'вертикальноеположениеэлемента': { 'авто': 'Auto', 'верх': 'Top', 'центр': 'Center', 'низ': 'Bottom' },
  'отображениекнопки': { 'авто': 'Auto', 'картинка': 'Picture', 'картинкаитекст': 'PictureAndText', 'текст': 'Text' },
  'видкнопкиформы': { 'обычнаякнопка': 'UsualButton', 'гиперссылка': 'Hyperlink', 'кнопкакоманднойпанели': 'CommandBarButton', 'гиперссылкакоманднойпанели': 'CommandBarHyperlink' },
  'положениекнопкивкоманднойпанели': { 'авто': 'Auto', 'вдополнительномподменю': 'InAdditionalSubmenu', 'вкоманднойпанели': 'InCommandBar', 'вкоманднойпанелиивдополнительномподменю': 'InCommandBarAndInAdditionalSubmenu' },
  'отображениезаголовка': {},
  'поведениеобычнойгруппы': { 'обычное': 'Usual', 'свертываемая': 'Collapsible', 'всплывающая': 'PopUp', 'авто': 'Auto' },
  'интервалмеждуэлементамиформы': { 'авто': 'Auto', 'нет': 'None', 'половинный': 'Half', 'одинарный': 'Single', 'полуторный': 'OneAndHalf', 'двойной': 'Double' },
  'отображениеподсказки': { 'авто': 'Auto', 'нет': 'None', 'всплывающая': 'Balloon', 'кнопка': 'Button', 'показыватьавто': 'ShowAuto',
    'показыватьсверху': 'ShowTop', 'показыватьслева': 'ShowLeft', 'показыватьснизу': 'ShowBottom', 'показыватьсправа': 'ShowRight' },
  'отображениефигурыкнопки': { 'авто': 'Auto', 'всегда': 'Always', 'приактивности': 'WhenActive', 'нет': 'None' },
  'отображениеуправленияобычнойгруппы': { 'гиперссылказаголовка': 'TitleHyperlink', 'картинка': 'Picture', 'кнопка': 'Button', 'кнопкавродительскомэлементе': 'ButtonInParentElement' },
  'отображениестраницформы': { 'нет': 'None', 'закладкисверху': 'TabsOnTop', 'закладкиснизу': 'TabsOnBottom',
    'закладкислевагоризонтально': 'TabsOnLeftHorizontal', 'закладкисправагоризонтально': 'TabsOnRightHorizontal', 'пролистывание': 'Swipe', 'авто': 'Auto' },
};
// Code in the English variant of the language: its item types, kinds and property names as the Russian one writes them.
const ENGLISH_TYPE = { formfield: 'ПолеФормы', formgroup: 'ГруппаФормы', formbutton: 'КнопкаФормы', formdecoration: 'ДекорацияФормы', formtable: 'ТаблицаФормы' };
const ENGLISH_KIND = { formfieldtype: 'видполяформы', formgrouptype: 'видгруппыформы', formdecorationtype: 'виддекорацииформы' };
let englishProps = null;
export function russianEffect(e) {
  if (e.op === 'addItem') { const t = ENGLISH_TYPE[String(e.itemType).toLowerCase()]; return t ? { ...e, itemType: t } : e; }
  if (e.op !== 'setProp' || !/^[A-Za-z]+$/.test(e.prop)) return e;
  englishProps ||= new Map([['type', 'вид'], ...Object.entries({ ...FALLBACK_PROPS, ...EXTRA_PROPS }).filter(([, en]) => en).map(([ru, en]) => [en.toLowerCase(), ru])]);
  const prop = englishProps.get(e.prop.toLowerCase());
  if (!prop) return e;
  const out = { ...e, prop: prop[0].toUpperCase() + prop.slice(1) };
  const kind = /^(\w+)\.(\w+)$/.exec(String(e.value));
  const family = kind && prop === 'вид' && ENGLISH_KIND[kind[1].toLowerCase()];
  if (family) {
    const tag = family === 'виддекорацииформы' ? kind[2] + 'Decoration' : kind[2];
    const ru = Object.keys(ENUMS[family] || {}).find((k) => ENUMS[family][k].toLowerCase() === tag.toLowerCase());
    out.value = family + '.' + (ru || kind[2]);
  }
  return out;
}
const TAG_ENUM = { 'видполяформы': 1, 'видгруппыформы': 1, 'виддекорацииформы': 1 };
// The Form.xml element of a kind (ВидПоляФормы.ПолеДиаграммы: ChartField) by the platform's help; a decoration's ends in Decoration.
function kindTag(family, value) {
  const en = (platformEnum(family) || {})[String(value).toLowerCase()];
  if (!en) return null;
  const tag = /^виддекорацииформы$/i.test(family) ? en + 'Decoration' : en;
  const kinds = globalThis.FormItemProperties && globalThis.FormItemProperties.kinds;
  return (kinds && Object.keys(kinds).find((k) => k.toLowerCase() === tag.toLowerCase())) || tag;
}
// Standard attributes as Form.xml binds them -> as the code and data sets name them.
const OVERLAY_STD_ATTRS = { number: 'номер', date: 'дата', code: 'код', description: 'наименование', posted: 'проведен',
  deletionmark: 'пометкаудаления', ref: 'ссылка', owner: 'владелец', parent: 'родитель', linenumber: 'номерстроки' };

const EXTRA_PROPS = { 'путькданным': 'DataPath', 'имякоманды': 'CommandName', 'группировка': 'Group', 'отображение': 'Representation',
  'отображатьзаголовок': 'ShowTitle', 'отображениестраниц': 'PagesRepresentation', 'гиперссылка': 'Hyperlink', 'заголовок': 'Title', 'вид': null };

// Used when the optional property dictionary (form-item-properties.js) is not built.
const FALLBACK_PROPS = { 'видимость': 'Visible', 'доступность': 'Enabled', 'толькопросмотр': 'ReadOnly', 'ширина': 'Width', 'высота': 'Height',
  'растягиватьпогоризонтали': 'HorizontalStretch', 'растягиватьповертикали': 'VerticalStretch', 'автомаксимальнаяширина': 'AutoMaxWidth',
  'автомаксимальнаявысота': 'AutoMaxHeight', 'положениезаголовка': 'TitleLocation', 'горизонтальноеположение': 'HorizontalAlign',
  'цветфона': 'BackColor', 'цветтекста': 'TextColor', 'шрифт': 'Font', 'шрифтзаголовка': 'TitleFont', 'формат': 'Format',
  'кнопкарегулирования': 'SpinButton', 'кнопкавыпадающегосписка': 'DropListButton', 'кнопкавыбора': 'ChoiceButton',
  'кнопкаочистки': 'ClearButton', 'минимальноезначение': 'MinValue', 'максимальноезначение': 'MaxValue', 'подсказкаввода': 'InputHint',
  'подсказка': 'ToolTip', 'многострочныйрежим': 'MultiLine', 'отметканезаполненного': 'MarkIncomplete', 'кнопкапоумолчанию': 'DefaultButton',
  'поведение': 'Behavior' };

// The values of a system enumeration as Form.xml writes them, by the platform's help: value (lower case) -> XML text.
const enumCatalogCache = new WeakMap();
function platformEnum(name) {
  const key = String(name).toLowerCase();
  const known = globalThis.BslFormItemNames?.enums[key];
  const catalog = globalThis.BslPlatformCatalog;
  if (!catalog) return known || null;
  let cache = enumCatalogCache.get(catalog);
  if (!cache) { cache = new Map(); enumCatalogCache.set(catalog, cache); }
  if (cache.has(key)) return cache.get(key);
  const type = catalog.t[key] || Object.values(catalog.t).find(entry => entry.e?.toLowerCase() === key);
  const values = type?.en ? Object.fromEntries(Object.values(type.p).flatMap(([ru, en]) =>
    en ? [[ru.toLowerCase(), en], [en.toLowerCase(), en]] : [])) : null;
  const result = values ? { ...values, ...known } : known || null;
  cache.set(key, result);
  return result;
}
// An XML text in the spelling a property's own values have (SpreadsheetDocumentField: SpreadSheetDocumentField).
const ownSpelling = (value, def) => (typeof value === 'string' && def && def.values ? def.values.find((v) => v.toLowerCase() === value.toLowerCase()) || value : value);

// A named value of the platform by its Russian name with the prefix Form.xml writes (WebЦвета.Красный: web:Red), or null.
const platformName = (family, name, prefix) => { const en = (platformEnum(family) || {})[String(name).toLowerCase()]; return en ? prefix + en : null; };

const normRu = (s) => String(s).toLowerCase().replace(/[\s_]/g, '').replace(/ё/g, 'е');

// shown value ('Истина', '"текст"', 'ВидПоляФормы.ПолеНадписи', 'Цвет(255, 255, 153)', ...) -> XML text or null
function xmlValue(shown, kind, type) {
  if (shown == null) return null;
  const s = String(shown).trim();
  if (/^⟨/.test(s)) return null;
  if (s === 'Истина') return 'true';
  if (s === 'Ложь') return 'false';
  if (/^-?\d+(\.\d+)?$/.test(s)) return s;
  if (/^"/.test(s)) { try { return JSON.parse(s); } catch { return s.slice(1, -1); } }
  const en = /^([\p{L}\d_]+)\.([\p{L}\d_]+)$/u.exec(s);
  if (en) {
    const table = ENUMS[en[1].toLowerCase()];
    if (table && table[en[2].toLowerCase()]) return table[en[2].toLowerCase()];
    if (/^(цветастиля|stylecolors)$/i.test(en[1])) return 'style:' + en[2];
    // A web or Windows colour by its Russian name too (WebЦвета.Красный: web:Red).
    if (/^(webцвета|webcolors)$/i.test(en[1])) return /^[A-Za-z]+$/.test(en[2]) ? 'web:' + en[2] : platformName('webцвета', en[2], 'web:');
    if (/^(windowsцвета|windowscolors)$/i.test(en[1])) return /^[A-Za-z]+$/.test(en[2]) ? 'win:' + en[2] : platformName('windowsцвета', en[2], 'win:');
    if (/^(шрифтыстиля|stylefonts)$/i.test(en[1])) return { font: { ref: 'style:' + en[2], kind: 'StyleItem' } };
    // A picture of the platform's library (БиблиотекаКартинок.Добавить: StdPicture.Add), else the configuration's.
    if (/^(библиотекакартинок|picturelib)$/i.test(en[1])) {
      return { picture: platformName('библиотекакартинок', en[2], 'StdPicture.') || (/^[A-Za-z]+$/.test(en[2]) && /^picturelib$/i.test(en[1]) ? 'StdPicture.' + en[2] : 'CommonPicture.' + en[2]) };
    }
    const platform = platformEnum(en[1]);
    if (platform || table) return (platform || {})[en[2].toLowerCase()] || null;
    return null;
  }
  const color = /^Цвет\((\d+), (\d+), (\d+)\)$/.exec(s);
  if (color) return '#' + color.slice(1).map((x) => Number(x).toString(16).padStart(2, '0').toUpperCase()).join('');
  const font = /^Шрифт\((.*)\)$/.exec(s);
  if (font) {
    const a = font[1].split(', ');
    const f = { ref: 'sys:DefaultGUIFont', kind: 'WindowsFont' };
    if (/^\d+$/.test(a[1] || '')) f.height = a[1];
    f.bold = a[2] === 'Истина' ? 'true' : 'false';
    f.italic = a[3] === 'Истина' ? 'true' : 'false';
    f.underline = a[4] === 'Истина' ? 'true' : 'false';
    f.strikeout = a[5] === 'Истина' ? 'true' : 'false';
    return { font: f };
  }
  void kind; void type;
  return null;
}

function propertyNode(tagName, def, value) {
  if (value && typeof value === 'object' && value.picture) {
    return { type: 'el', name: tagName, attrs: [], children: [
      { type: 'el', name: 'xr:Ref', attrs: [], children: [{ type: 'text', value: esc(value.picture) }] },
      { type: 'el', name: 'xr:LoadTransparent', attrs: [], children: [{ type: 'text', value: 'true' }] }] };
  }
  if (value && typeof value === 'object' && value.font) {
    const f = value.font;
    return { type: 'el', name: tagName, attrs: Object.entries(f).filter(([k]) => k !== 'kind').concat([['kind', f.kind]]).map(([k, v]) => [k, esc(v)]), children: [] };
  }
  // A choice list the code filled (СписокВыбора.Добавить(Значение, Представление)), as the Designer writes it.
  if (value && typeof value === 'object' && value.choices) {
    const text = (s) => ({ type: 'text', value: esc(s) });
    const el = (name, attrs, children) => ({ type: 'el', name, attrs, children });
    return el(tagName, [], value.choices.map((c) => {
      const v = c.value;
      const type = typeof v === 'number' ? 'xs:decimal' : typeof v === 'boolean' ? 'xs:boolean' : 'xs:string';
      const shown = c.text != null && c.text !== '' ? String(c.text) : String(v);
      return el('xr:Item', [], [el('xr:Presentation', [], []), el('xr:CheckState', [], [text('0')]),
        el('xr:Value', [['xsi:type', 'FormChoiceListDesTimeValue']], [
          el('Presentation', [], [el('v8:item', [], [el('v8:lang', [], [text('ru')]), el('v8:content', [], [text(shown)])])]),
          el('Value', [['xsi:type', type]], [text(v == null || typeof v === 'object' ? shown : String(v))])])]);
    }));
  }
  const str = String(value);
  if (tagName === 'Title' || tagName === 'Format' || tagName === 'ToolTip' || tagName === 'InputHint' || (def && def.type === 'LocalString')) {
    return { type: 'el', name: tagName, attrs: tagName === 'Title' ? [['formatted', 'false']] : [], children: [
      { type: 'el', name: 'v8:item', attrs: [], children: [
        { type: 'el', name: 'v8:lang', attrs: [], children: [{ type: 'text', value: 'ru' }] },
        { type: 'el', name: 'v8:content', attrs: [], children: [{ type: 'text', value: esc(str) }] }] }] };
  }
  if (tagName === 'MinValue' || tagName === 'MaxValue') return { type: 'el', name: tagName, attrs: [['xsi:type', 'xs:decimal']], children: [{ type: 'text', value: esc(str) }] };
  return { type: 'el', name: tagName, attrs: [], children: [{ type: 'text', value: esc(str) }] };
}

// A condition without its negation: «НЕ (X)» and «Не X» are decided by X.
export function condBase(c) {
  let base = /^НЕ \((.*)\)$/.exec(c) ? /^НЕ \((.*)\)$/.exec(c)[1] : c;
  if (/^не\s+/i.test(base)) base = base.replace(/^не\s+/i, '').replace(/^\((.*)\)$/, '$1');
  return base;
}

function setProperty(item, tagName, def, value, dict) {
  placeProperty(item, tagName, propertyNode(tagName, def, value), dict);
}

function placeProperty(item, tagName, node, dict) {
  const existing = el1(item, tagName);
  if (existing) { item.children[item.children.indexOf(existing)] = node; return; }
  // Keep the platform's child order when the dictionary knows it.
  const order = dict && dict.kinds && dict.kinds[item.name] ? dict.kinds[item.name].order : null;
  const pos = order ? order.indexOf(tagName) : -1;
  if (pos >= 0) {
    const after = item.children.findIndex((c) => c.type === 'el' && order.indexOf(c.name) > pos);
    if (after >= 0) { item.children.splice(after, 0, node); return; }
  }
  const child = el1(item, 'ChildItems');
  if (child) item.children.splice(item.children.indexOf(child), 0, node);
  else item.children.push(node);
}

// The property of one item given to another of the same kind.
function copyProperty(from, to, tagName, dict) {
  const value = el1(from, tagName);
  const own = el1(to, tagName);
  if (value) placeProperty(to, tagName, JSON.parse(JSON.stringify(value)), dict);
  else if (own) to.children.splice(to.children.indexOf(own), 1);
}

function resolveProperty(dict, tag, bslName) {
  const n = normRu(bslName);
  if (n === 'вид') return null;
  const kind = dict && dict.kinds && dict.kinds[tag];
  const props = kind ? Object.entries(kind.props).filter(([, def]) => !def.attribute) : [];
  // The palette names most properties as the code does (Ширина подчиненных элементов: ШиринаПодчиненныхЭлементов,
  // a label field's Гиперссылка: Hiperlink).
  for (const [k, def] of props) if (def.ru && normRu(def.ru) === n) return { tag: k, def };
  if (EXTRA_PROPS[n] !== undefined) return EXTRA_PROPS[n] ? { tag: EXTRA_PROPS[n], def: null } : null;
  // Else the syntax helper's name (КнопкаСпискаВыбора: ChoiceListButton, palette «Кнопка выбора из списка»), unless the
  // palette gives that element to another property of the code (a group's VerticalAlign is ВертикальноеПоложениеПодчиненных).
  const names = globalThis.BslFormItemNames;
  const helper = names && names.props[n];
  const own = helper && props.find(([k]) => k.toLowerCase() === helper.toLowerCase());
  const claimed = own && own[1].ru ? names.props[normRu(own[1].ru)] : null;
  if (own && (!claimed || claimed.toLowerCase() === helper.toLowerCase())) return { tag: own[0], def: own[1] };
  // The code names a property in English (Visible).
  for (const [k, def] of props) if ((def.en && normRu(def.en) === n) || normRu(k) === n) return { tag: k, def };
  if (FALLBACK_PROPS[n]) return { tag: FALLBACK_PROPS[n], def: null };
  const en = Object.values(FALLBACK_PROPS).find((tagName) => normRu(tagName) === n);
  return en ? { tag: en, def: null } : null;
}

// Apply only the effects chosen by a caller. In contrast to building the
// preview overlay, this keeps the saved form's events, rules and untouched XML.
export function applyFormPropertyEdits(xml, effects, dict) {
  const form = formRoot(parseXml(xml, true));
  if (!form) throw new Error('В исходном XML отсутствует элемент Form');
  const { map } = indexItems(form);
  const changes = new Map();
  for (const effect of effects) {
    const item = effect.op === 'setFormProp' ? form : map.get(String(effect.item).toLowerCase())?.node;
    const tag = item && resolveProperty(dict, item.name, effect.prop);
    const value = tag && ownSpelling(xmlValue(effect.value, tag.def?.kind, tag.def?.type), tag.def);
    if (!item || !tag || value == null)
      throw new Error('Не удалось перенести свойство ' + (effect.item || 'Form') + '.' + effect.prop);
    const existing = el1(item, tag.tag);
    const next = propertyNode(tag.tag, tag.def, value);
    const edits = changes.get(item) || [];
    edits.push({ existing, next, tag: tag.tag });
    changes.set(item, edits);
  }

  const patches = new Map();
  function patch(start, end, text) {
    const previous = patches.get(start);
    if (previous && start !== end) {
      if (previous.end !== start) throw new Error('Два изменения затрагивают один XML-элемент');
      previous.end = end;
      previous.text += text;
    } else if (previous) previous.text = previous.end === start ? previous.text + text : text + previous.text;
    else patches.set(start, { start, end, text });
  }
  function indentation(position) {
    const leading = xml.slice(xml.lastIndexOf('\n', position - 1) + 1, position);
    return /^[\t ]*$/.test(leading) ? leading : '';
  }
  const newline = xml.includes('\r\n') ? '\r\n' : '\n';
  for (const [item, edits] of changes) {
    const order = dict?.kinds?.[item.name]?.order || [];
    const inserted = [];
    for (const { existing, next, tag } of edits.sort((a, b) => order.indexOf(a.tag) - order.indexOf(b.tag))) {
      if (existing) {
        const translated = els(next, 'v8:item')[0];
        const translations = els(existing, 'v8:item');
        const russian = translations.find(entry => textOf(el1(entry, 'v8:lang')).trim() === 'ru');
        if (translated && translations.length && existing.open !== existing.end) {
          const content = russian && el1(russian, 'v8:content');
          const text = textOf(el1(translated, 'v8:content'));
          if (content && content.open !== content.end) patch(content.open, content.close, text);
          else if (content) patch(content.start, content.end, '<v8:content>' + text + '</v8:content>');
          else if (russian) patch(russian.start, russian.end, serializeXml(translated));
          else patch(existing.close, existing.close, serializeXml(translated));
        } else if (!els(existing).length && !els(next).length && existing.open !== existing.end && !next.attrs.length) {
          patch(existing.open, existing.close, textOf(next));
        } else patch(existing.start, existing.end, serializeXml(next));
        continue;
      }
      if (item.open === item.end) { inserted.push(serializeXml(next)); continue; }
      const index = order.indexOf(tag);
      const anchor = (index >= 0 && els(item).find(child => order.indexOf(child.name) > index)) || el1(item, 'ChildItems');
      if (anchor) {
        const indent = indentation(anchor.start);
        patch(anchor.start, anchor.start, serializeXml(next) + (indent ? newline + indent : ''));
      } else {
        const indent = indentation(item.close);
        patch(item.close, item.close, serializeXml(next) + (indent ? newline + indent : ''));
      }
    }
    if (inserted.length)
      patch(item.end - 2, item.end, '>' + inserted.join('') + '</' + item.name + '>');
  }
  let result = xml;
  for (const { start, end, text } of [...patches.values()].sort((a, b) => b.start - a.start))
    result = result.slice(0, start) + text + result.slice(end);
  return result;
}

// ---------- conditional appearance ----------
const XML_CMP = { Equal: '=', NotEqual: '<>', Filled: 'filled', NotFilled: 'notfilled', Greater: '>', GreaterOrEqual: '>=', Less: '<', LessOrEqual: '<=' };
const BSL_CMP = { 'равно': '=', 'неравно': '<>', 'заполнено': 'filled', 'незаполнено': 'notfilled', 'больше': '>', 'большеилиравно': '>=', 'меньше': '<', 'меньшеилиравно': '<=' };
const ORDER_CMP = { '>': (a, b) => a > b, '>=': (a, b) => a >= b, '<': (a, b) => a < b, '<=': (a, b) => a <= b };
const APPEARANCE = { 'видимость': 'Visible', 'доступность': 'Enabled', 'толькопросмотр': 'ReadOnly', 'цветтекста': 'TextColor', 'цветфона': 'BackColor', 'шрифт': 'Font' };

// Whether a comparison holds for an empty new object: true, false or null (cannot tell).
// Values of the form's data in the interactive preview (path in lower case ->
// mock value); null for a new object with nothing filled. Set by buildOverlay.
let currentValues = null;
// Attributes of referenced objects from the data set (reference text in lower
// case -> { attribute in lower case -> value }); set by buildOverlay.
let currentObjects = null;

// The table row a conditional appearance is evaluated for: { prefix: 'объект.товары', row }.
let currentRowCtx = null;

// The value of a data path: a column of the current row, the form's data,
// else an attribute of a referenced object reached through it
// (Объект.Контрагент.ЮрФизЛицо).
function lookupValue(key) {
  if (currentRowCtx && key.startsWith(currentRowCtx.prefix + '.')) {
    const field = key.slice(currentRowCtx.prefix.length + 1);
    const hit = Object.keys(currentRowCtx.row || {}).find((k) => k.toLowerCase() === field);
    return hit ? currentRowCtx.row[hit] : null;
  }
  if (!currentValues) return undefined;
  if (currentValues.has(key)) return currentValues.get(key);
  if (!currentObjects) return undefined;
  const parts = key.split('.');
  for (let i = parts.length - 1; i > 0; i--) {
    const head = parts.slice(0, i).join('.');
    if (!currentValues.has(head)) continue;
    let v = currentValues.get(head);
    for (const name of parts.slice(i)) {
      const obj = typeof v === 'string' ? currentObjects.get(canonRef(v)) : null;
      if (!obj) return undefined;
      v = obj.has(name) ? obj.get(name) : null;
    }
    return v;
  }
  return undefined;
}

// The empty reference as the code (ПустаяСсылка) and Form.xml (Catalog.X.EmptyRef) write it.
const EMPTY_REF_TEXT = /\.(ПустаяСсылка|EmptyRef)(\(\))?$/i;
const isFilledValue = (v) => !(v == null || v === '' || v === false || v === 0 || v === '<пусто>' || EMPTY_REF_TEXT.test(String(v)));
// A value of Form.xml or of the code that is empty: '', false, any zero, the empty reference, Неопределено.
const isEmptyText = (s) => s === '' || s === 'false' || (/^[-+]?\d+(\.\d+)?$/.test(s) && Number(s) === 0) || EMPTY_REF_TEXT.test(s) || s === 'Неопределено';
const valueText = (v) => canonRef(v);

function emptyComparison(left, cmp, right) {
  if (!left) return null;
  const key = String(left).trim().toLowerCase();
  const known = lookupValue(key);
  // A value a handler computed and the analysis could not decides nothing.
  if (known === UNKNOWN_VALUE) return null;
  if (ORDER_CMP[cmp]) {
    // An empty number is 0; a value that is not a number cannot be ordered here.
    const b = Number(right);
    const a = known === undefined ? 0 : known === null ? 0 : known;
    return typeof a === 'number' && right != null && right !== '' && !Number.isNaN(b) ? ORDER_CMP[cmp](a, b) : null;
  }
  if (known !== undefined) {
    const v = known;
    if (cmp === 'filled') return isFilledValue(v);
    if (cmp === 'notfilled') return !isFilledValue(v);
    if ((cmp === '=' || cmp === '<>') && right != null) {
      if (v === '<заполнено>') return null;
      const same = typeof v === 'boolean' ? String(v) === String(right).toLowerCase()
        : typeof v === 'number' ? Number(right) === v : valueText(v) === valueText(right);
      return cmp === '=' ? same : !same;
    }
    return null;
  }
  if (cmp === 'filled') return false;
  if (cmp === 'notfilled') return true;
  if (cmp !== '=' && cmp !== '<>') return null;
  const empty = right === null ? null : isEmptyText(right);
  if (empty === null) return null;
  return cmp === '=' ? empty : !empty;
}

// A switched off item or group (use = false) takes no part in its filter.
const inUse = (item) => textOf(el1(item, 'dcsset:use')).trim() !== 'false';
function readXmlFilter(node) {
  if (!node) return true;
  const results = els(node, 'dcsset:item').filter(inUse).map(evalXmlFilterItem);
  if (results.includes(false)) return false;
  if (results.includes(null)) return null;
  return true;
}
function evalXmlFilterItem(item) {
  if (attrOf(item, 'xsi:type') === 'dcsset:FilterItemGroup') {
    const kind = textOf(el1(item, 'dcsset:groupType'));
    const parts = els(item, 'dcsset:item').filter(inUse).map(evalXmlFilterItem);
    // A group with nothing switched on does not filter.
    if (!parts.length) return true;
    if (kind === 'OrGroup') return parts.includes(true) ? true : parts.includes(null) ? null : false;
    if (kind === 'NotGroup') { const v = parts.includes(false) ? false : parts.includes(null) ? null : true; return v === null ? null : !v; }
    return parts.includes(false) ? false : parts.includes(null) ? null : true;
  }
  const left = textOf(el1(item, 'dcsset:left'));
  const cmp = XML_CMP[textOf(el1(item, 'dcsset:comparisonType'))];
  const rightNode = el1(item, 'dcsset:right');
  const right = rightNode ? unesc(textOf(rightNode).trim()) : null;
  return cmp ? emptyComparison(left, cmp, right) : null;
}

function xmlAppearance(item) {
  const out = [];
  for (const p of els(el1(item, 'dcsset:appearance') || { children: [] }, 'dcscor:item')) {
    if (textOf(el1(p, 'dcsset:use')) === 'false') continue;
    const name = textOf(el1(p, 'dcscor:parameter')).trim();
    const valueNode = el1(p, 'dcscor:value');
    out.push({ name, valueNode, value: valueNode ? textOf(valueNode).trim() : '' });
  }
  return out;
}

function xmlConditionalAppearance(form) {
  const ca = el1(form, 'ConditionalAppearance');
  if (!ca) return [];
  return els(ca, 'dcsset:item').filter((r) => textOf(el1(r, 'dcsset:use')) !== 'false').map((r) => ({
    fields: els(el1(r, 'dcsset:selection') || { children: [] }, 'dcsset:item').map((s) => textOf(el1(s, 'dcsset:field')).trim()),
    holds: readXmlFilter(el1(r, 'dcsset:filter')),
    filter: el1(r, 'dcsset:filter'),
    appearance: xmlAppearance(r),
    origin: 'ca',
    src: 'Form.xml',
  }));
}

function codeConditionalAppearance(effects) {
  return effects.filter((e) => e.op === 'conditionalAppearance').map((e) => {
    const results = (e.filterItems || []).map((f) => emptyComparison(f.left, BSL_CMP[String(f.cmp).toLowerCase()] || null, f.right));
    const holds = !e.cond.length && (results.includes(false) ? false : results.includes(null) ? null : true);
    return {
      fields: e.fields,
      holds: e.cond.length ? null : holds,
      appearance: Object.entries(e.appearance).map(([name, value]) => ({ name, value })),
      filterItems: e.filterItems || [],
      origin: e.origin || 'code',
      src: e.src,
      cond: e.cond,
      effect: e,
    };
  });
}

// ---------- overlay ----------
const TYPE_TAG = { 'ПолеФормы': 'InputField', 'ГруппаФормы': 'UsualGroup', 'КнопкаФормы': 'Button', 'ДекорацияФормы': 'LabelDecoration', 'ТаблицаФормы': 'Table' };

// A platform type of a form attribute by its name in either language -> its XML name.
const PLATFORM_TYPE_XML = new Map(Object.entries({
  'строка': 'xs:string', 'string': 'xs:string', 'число': 'xs:decimal', 'number': 'xs:decimal',
  'булево': 'xs:boolean', 'boolean': 'xs:boolean', 'дата': 'xs:dateTime', 'date': 'xs:dateTime',
  'форматированнаястрока': 'v8ui:FormattedString', 'formattedstring': 'v8ui:FormattedString',
  'списокзначений': 'v8:ValueListType', 'valuelist': 'v8:ValueListType',
  'таблицазначений': 'v8:ValueTable', 'valuetable': 'v8:ValueTable',
  'деревозначений': 'v8:ValueTree', 'valuetree': 'v8:ValueTree',
  'стандартныйпериод': 'v8:StandardPeriod', 'standardperiod': 'v8:StandardPeriod',
  'стандартнаядатаначала': 'v8:StandardBeginningDate', 'standardbeginningdate': 'v8:StandardBeginningDate',
  'уникальныйидентификатор': 'v8:UUID', 'uuid': 'v8:UUID',
  'хранилищезначения': 'v8:ValueStorage', 'valuestorage': 'v8:ValueStorage',
  'описаниетипов': 'v8:TypeDescription', 'typedescription': 'v8:TypeDescription',
  'двоичныеданные': 'xs:base64Binary', 'binarydata': 'xs:base64Binary',
  'картинка': 'v8ui:Picture', 'picture': 'v8ui:Picture', 'цвет': 'v8ui:Color', 'color': 'v8ui:Color',
  'шрифт': 'v8ui:Font', 'font': 'v8ui:Font',
  'динамическийсписок': 'cfg:DynamicList', 'dynamiclist': 'cfg:DynamicList',
  'компоновщикнастроеккомпоновкиданных': 'dcsset:SettingsComposer', 'datacompositionsettingscomposer': 'dcsset:SettingsComposer',
}));
// Types whose prefix the form's root does not declare carry their namespace, as the Designer writes them.
const TYPE_NAMESPACES = {
  'mxl:SpreadsheetDocument': 'http://v8.1c.ru/8.2/data/spreadsheet',
  'fd:FormattedDocument': 'http://v8.1c.ru/8.2/data/formatted-document',
};
['табличныйдокумент', 'spreadsheetdocument'].forEach((n) => PLATFORM_TYPE_XML.set(n, 'mxl:SpreadsheetDocument'));
['форматированныйдокумент', 'formatteddocument'].forEach((n) => PLATFORM_TYPE_XML.set(n, 'fd:FormattedDocument'));
const REF_TYPE_XML = {
  'справочникссылка': 'CatalogRef', 'документссылка': 'DocumentRef', 'перечислениессылка': 'EnumRef',
  'планвидовхарактеристикссылка': 'ChartOfCharacteristicTypesRef', 'плансчетовссылка': 'ChartOfAccountsRef',
  'планвидоврасчетассылка': 'ChartOfCalculationTypesRef', 'планобменассылка': 'ExchangePlanRef',
  'бизнеспроцессссылка': 'BusinessProcessRef', 'задачассылка': 'TaskRef',
  'справочникобъект': 'CatalogObject', 'документобъект': 'DocumentObject', 'обработкаобъект': 'DataProcessorObject',
  'отчетобъект': 'ReportObject', 'внешняяобработкаобъект': 'ExternalDataProcessorObject', 'внешнийотчетобъект': 'ExternalReportObject',
};
Object.values(REF_TYPE_XML).forEach((n) => { REF_TYPE_XML[n.toLowerCase()] = n; });

// The type text of ОписаниеТипов (several types joined by ", ", qualifiers after them) -> <v8:Type> and its qualifiers.
function typeXml(typeText) {
  const parts = String(typeText || '').split(/\s*,\s*(?![^()]*\))/).filter(Boolean);
  let types = '', quals = '';
  for (const part of parts) {
    const m = /^([^()]+?)\s*(?:\(([^)]*)\))?$/.exec(part.trim());
    if (!m) continue;
    const name = m[1], args = m[2] != null ? m[2].split(/\s*,\s*/) : null;
    const dot = name.indexOf('.');
    let xml = dot > 0 ? (REF_TYPE_XML[name.slice(0, dot).toLowerCase()] ? 'cfg:' + REF_TYPE_XML[name.slice(0, dot).toLowerCase()] + name.slice(dot) : null)
      : PLATFORM_TYPE_XML.get(name.toLowerCase()) || null;
    if (!xml) continue;
    const ns = TYPE_NAMESPACES[xml];
    types += ns ? '<v8:Type xmlns:' + xml.split(':')[0] + '="' + ns + '">' + xml + '</v8:Type>' : '<v8:Type>' + xml + '</v8:Type>';
    if (xml === 'xs:decimal' && args && /^\d+$/.test(args[0])) {
      quals += '<v8:NumberQualifiers><v8:Digits>' + args[0] + '</v8:Digits><v8:FractionDigits>' + (/^\d+$/.test(args[1] || '') ? args[1] : 0)
        + '</v8:FractionDigits><v8:AllowedSign>Any</v8:AllowedSign></v8:NumberQualifiers>';
    } else if (xml === 'xs:string') {
      quals += '<v8:StringQualifiers><v8:Length>' + (args && /^\d+$/.test(args[0]) ? args[0] : 0) + '</v8:Length><v8:AllowedLength>Variable</v8:AllowedLength></v8:StringQualifiers>';
    } else if (xml === 'xs:dateTime' && args) {
      const fraction = /(ДатаВремя|DateTime)$/i.test(args[0]) ? 'DateTime' : /(Время|Time)$/i.test(args[0]) ? 'Time' : /(Дата|Date)$/i.test(args[0]) ? 'Date' : '';
      if (fraction) quals += '<v8:DateQualifiers><v8:DateFractions>' + fraction + '</v8:DateFractions></v8:DateQualifiers>';
    }
  }
  return types ? types + quals : null;
}

// state: the form's data (path -> value) the conditional appearance is
// evaluated with; objects: the data set's referenced objects.
export function buildOverlay({ xml, baseXml, extensionName, extensionChanges, report, mode, dict, state, objects }) {
  currentValues = state ? new Map(Object.entries(state).map(([k, v]) => [k.toLowerCase(), v])) : null;
  currentObjects = objects ? new Map(Object.entries(objects).map(([k, o]) => [canonRef(k),
    new Map(Object.entries(o || {}).map(([a, v]) => [a.toLowerCase(), v]))])) : null;
  try { return overlayOf({ xml, baseXml, extensionName, extensionChanges, report, mode, dict, state }); } finally { currentValues = null; currentObjects = null; }
}

// What the interactive preview needs of an element: where its value lives, the
// values of its choice list, and the handler chain of an event (ПриИзменении
// is OnChange, a button's Нажатие is the action of its command).
// The interactive preview asks about many items of one view: its form is
// parsed and indexed once (the last few views are kept; nothing changes them).
const detailForms = new Map();
function detailForm(xml) {
  let hit = detailForms.get(xml);
  if (!hit) {
    const form = formRoot(parseXml(xml));
    hit = { form, items: form ? indexItems(form).map : null };
    detailForms.set(xml, hit);
    while (detailForms.size > 4) detailForms.delete(detailForms.keys().next().value);
  }
  return hit;
}

export function formItemDetails(xml, name, event) {
  const { form, items } = detailForm(xml);
  if (!form) return null;
  const it = items.get(String(name).toLowerCase());
  if (!it) return null;
  const node = it.node;
  const dp = el1(node, 'DataPath');
  const choices = [];
  const list = el1(node, 'ChoiceList');
  for (const item of list ? els(list, 'xr:Item') : []) {
    const v = el1(item, 'xr:Value');
    const inner = v && el1(v, 'Value');
    const raw = inner || v;
    if (!raw) { choices.push(null); continue; }
    const type = attrOf(raw, 'xsi:type') || '';
    const text = unesc(textOf(raw).trim());
    choices.push(/boolean/.test(type) ? text === 'true' : /decimal/.test(type) ? Number(text)
      : text.replace(/^Enum\.([^.]+)\.EnumValue\./, 'Перечисления.$1.'));
  }
  const chain = (eventsNode, eventName) => {
    const out = { main: null, before: [], after: [], override: null };
    for (const e of eventsNode ? els(eventsNode, 'Event') : []) {
      if (attrOf(e, 'name') !== eventName) continue;
      const h = unesc(textOf(e).trim());
      const ct = attrOf(e, 'callType');
      if (ct === 'Before') out.before.push(h); else if (ct === 'After') out.after.push(h);
      else if (ct === 'Override') out.override = h; else out.main = h;
    }
    return out;
  };
  let handlers = chain(el1(node, 'Events'), event || 'OnChange');
  let command = null;
  const cn = el1(node, 'CommandName');
  const ref = cn ? /^Form\.Command\.(.+)$/.exec(textOf(cn).trim()) : null;
  if (ref && (!event || event === 'Click')) {
    command = ref[1];
    const cmd = els(el1(form, 'Commands') || { children: [] }, 'Command').find((c) => attrOf(c, 'name') === command);
    handlers = { main: null, before: [], after: [], override: null };
    for (const a of cmd ? els(cmd, 'Action') : []) {
      const ct = attrOf(a, 'callType');
      const h = unesc(textOf(a).trim());
      if (ct === 'Before') handlers.before.push(h); else if (ct === 'After') handlers.after.push(h);
      else if (ct === 'Override') handlers.override = h; else handlers.main = h;
    }
  }
  return { name: attrOf(node, 'name'), tag: node.name, dataPath: dp ? unesc(textOf(dp).trim()) : '', choices, handlers, command };
}

function overlayOf({ xml, baseXml, extensionName, extensionChanges, report, mode, dict, state }) {
  const doc = parseXml(xml);
  const form = formRoot(doc);
  if (!form) return { xml, marks: {} };
  const { map: items, maxId } = indexItems(form);
  let nextId = Math.max(maxId, 0) + 100000;
  const marks = {};
  // Where the form's attributes and commands came from, as marks of items
  // are: { attributes, commands } of lower-case name (a column: Владелец.Имя)
  // -> { name, origins, conditional, notes }.
  const members = { attributes: {}, commands: {} };
  const memberMark = (kind, name, origin, note, conditional) => {
    const key = String(name).toLowerCase();
    const m = members[kind][key] || (members[kind][key] = { name: String(name), origins: [], conditional: false, notes: [] });
    if (!m.origins.includes(origin)) m.origins.push(origin);
    if (note && !m.notes.includes(note)) m.notes.push(note);
    if (conditional) m.conditional = true;
  };
  let buttons = null; // buttonsOf()
  let holders = null; // detach()
  const currentPages = new Map(); // Pages (lower case) -> page name
  const pages = {};
  // e: the effect behind the note; it gives the module and line that made it.
  const mark = (name, origin, note, conditional, e) => {
    const it = items.get(String(name).toLowerCase());
    if (!it) return;
    const id = attrOf(it.node, 'id');
    const m = marks[id] || (marks[id] = { name: attrOf(it.node, 'name'), origins: [], conditional: false, notes: [], sources: [] });
    if (origin != null && !m.origins.includes(origin)) m.origins.push(origin);
    if (note && !m.notes.includes(note)) {
      m.notes.push(note);
      m.sources.push({ text: e ? note.replace(' ← ' + e.src, '') : note, origin, conditional: !!conditional,
        src: e ? e.src : '', file: e && e.file ? e.file : '', line: e && e.at ? e.at.line : 0, via: e && e.via ? e.via : '',
        handler: e && e.handlerFile ? { name: e.handler || unquote(e.value), file: e.handlerFile, line: e.handlerAt.line } : null,
        // The conditions the effect depends on, as a data set's conditions name them.
        conds: e && e.cond ? [...new Set((e.condAtoms || e.cond).filter((c) => !/^(для каждого|цикл |пока )/i.test(c)).map(condBase))] : [] });
    }
    if (conditional) m.conditional = true;
  };
  const PHASE = { OnReadAtServer: 'ПриЧтенииНаСервере', OnOpen: 'ПриОткрытии' };
  // The conditions themselves stay out of the notes (the tooltip and the inspector show them): the link to the line
  // leads to them, the mark says «по условию» and the conditions go to the data set as sources[].conds.
  const cond = (e) => (e.phase ? ' (' + (PHASE[e.phase] || e.phase) + ')' : '')
    + (e.alts ? ' [варианты: ' + e.alts.join(' | ') + ']' : '');
  const originOf = (e) => (e.origin === 'bsp' ? 'bsp' : e.origin ? 'ext:' + e.origin : 'code');

  // What the extensions' forms add and change (mergeExtensions).
  if (extensionChanges) {
    for (const [lname, ext] of extensionChanges.added) mark(lname, 'ext:' + ext, 'добавлен расширением ' + ext, false);
    const title = (lname, prop) => {
      const it = items.get(lname);
      const def = it && dict && dict.kinds[it.node.name] ? dict.kinds[it.node.name].props[prop] : null;
      return prop === 'Events' ? 'события' : def && def.ru ? def.ru : prop;
    };
    for (const [lname, list] of extensionChanges.changed)
      for (const c of list) mark(lname, 'ext:' + c.ext, 'изменён расширением ' + c.ext + ': ' + c.props.map((p) => title(lname, p)).join(', '), false);
    // The handlers an extension set: the inspector lists them under it, apart from the form's own.
    for (const [lname, list] of extensionChanges.events || []) {
      const it = items.get(lname);
      if (!it) continue;
      for (const h of list) mark(lname, 'ext:' + h.ext, null, false);
      const m = marks[attrOf(it.node, 'id')];
      if (m) m.extEvents = (m.extEvents || []).concat(list);
    }
    for (const [lname, list] of extensionChanges.handlers || [])
      for (const h of list) mark(lname, 'ext:' + h.ext, 'обработчик ' + h.proc + ' изменён расширением ' + h.ext + ' (&' + h.kind + ')', false);
    for (const [lname, ext] of extensionChanges.attributes || []) memberMark('attributes', lname, 'ext:' + ext, 'добавлен расширением ' + ext);
    for (const [lname, ext] of extensionChanges.commands || []) memberMark('commands', lname, 'ext:' + ext, 'добавлена расширением ' + ext);
    if (extensionChanges.attributes && extensionChanges.attributes.size) {
      for (const [lname, it] of items) {
        if (extensionChanges.added.has(lname)) continue;
        const head = unesc(textOf(el1(it.node, 'DataPath')).trim()).split('.')[0];
        const ext = head && extensionChanges.attributes.get(head.toLowerCase());
        if (ext) mark(lname, 'ext:' + ext, 'реквизит ' + head + ' добавлен расширением ' + ext, false);
      }
    }
  }
  if (mode === 'code') {
    // Items the extension form adds over the configuration's form.
    if (!extensionChanges && baseXml && extensionName) {
      const baseItems = indexItems(formRoot(parseXml(baseXml)) || { children: [] }).map;
      for (const [lname] of items) if (!baseItems.has(lname)) mark(lname, 'ext:' + extensionName, 'добавлен расширением ' + extensionName, false);
      const baseAttributes = formMemberNames(baseXml, 'Attributes', 'Attribute'), baseCommands = formMemberNames(baseXml, 'Commands', 'Command');
      for (const a of formMemberNames(xml, 'Attributes', 'Attribute')) if (a && !baseAttributes.has(a)) memberMark('attributes', a, 'ext:' + extensionName, 'добавлен расширением ' + extensionName);
      for (const c of formMemberNames(xml, 'Commands', 'Command')) if (c && !baseCommands.has(c)) memberMark('commands', c, 'ext:' + extensionName, 'добавлена расширением ' + extensionName);
    }
    applyEffects();
    applyCurrentPages();
    applyUserVisibility();
    hideEmptyGroups();
  }

  // The running form does not show a page or a group none of whose items is
  // visible (all hidden by the code, functional options or users' visibility).
  function hideEmptyGroups() {
    const AUX = /^(ExtendedTooltip|ContextMenu|AutoCommandBar|SearchStringAddition|ViewStatusAddition|SearchControlAddition)$/;
    const hidden = (n) => { const v = el1(n, 'Visible'); return !!v && textOf(v).trim() === 'false'; };
    (function walk(node) {
      const kids = el1(node, 'ChildItems');
      const items = kids ? els(kids).filter((c) => attrOf(c, 'name') && !AUX.test(c.name)) : [];
      for (const c of items) walk(c);
      if (!/^(Page|UsualGroup)$/.test(node.name) || !items.length || hidden(node) || !items.every(hidden)) return;
      setProperty(node, 'Visible', null, 'false', dict);
      mark(attrOf(node, 'name'), 'code', 'скрыта: нет видимых элементов', false);
    })(form);
  }

  // The running form shows nobody an item whose «Видимость для пользователя»
  // is off (the user turns it on in «Изменить форму»); the designer's view keeps
  // it. A role's own value differs per user: such an item stays and is marked.
  function applyUserVisibility() {
    for (const it of items.values()) {
      const uv = el1(it.node, 'UserVisible');
      const common = uv && el1(uv, 'xr:Common');
      if (!common || textOf(common).trim() !== 'false') continue;
      const roles = els(uv).filter((c) => c.name === 'xr:Value').map((c) => attrOf(c, 'name')).filter(Boolean);
      const name = attrOf(it.node, 'name');
      if (roles.length) { mark(name, 'code', 'видимость для пользователя: только для ролей ' + roles.join(', '), true); continue; }
      setProperty(it.node, 'Visible', null, 'false', dict);
      mark(name, 'code', 'скрыт: видимость для пользователя = Ложь (включается в «Изменить форму»)', false);
    }
  }
  const caRules = [...xmlConditionalAppearance(form), ...(mode === 'code' ? codeConditionalAppearance(report ? report.effects : []) : [])];
  applyConditionalAppearance(caRules);
  // Values the code or the mock set put into attributes, shown in their fields.
  const values = {};
  if (mode === 'code' && report && report.values || state) {
    const byPath = new Map(((report && report.values) || []).map((v) => [String(v.path).toLowerCase(), v.text]));
    // The values typed or chosen in the interactive preview win.
    // A reference shows its object's name when the data set describes it.
    const named = (v) => { const o = typeof v === 'string' && currentObjects ? currentObjects.get(canonRef(v)) : null; return o && o.has('наименование') ? String(o.get('наименование')) : null; };
    // The analysis' own text of the same value wins (an enumeration value's synonym).
    const reported = new Map(((report && report.values) || []).map((v) => [String(v.path).toLowerCase(), v]));
    for (const [k, v] of Object.entries(state || {})) {
      if (Array.isArray(v)) continue;
      const r = reported.get(k.toLowerCase());
      byPath.set(k.toLowerCase(), named(v) || (r && r.raw === v && r.text != null ? r.text : stateText(v)));
    }
    for (const it of items.values()) {
      if (it.inTable) continue;
      const dp = el1(it.node, 'DataPath');
      const path = dp ? unesc(textOf(dp)).trim().toLowerCase() : '';
      // Form.xml binds standard attributes in English (Объект.Number), a data set names them in Russian.
      const alias = path.replace(/\.([a-z]+)$/, (m, n) => (OVERLAY_STD_ATTRS[n] ? '.' + OVERLAY_STD_ATTRS[n] : m));
      if (path && byPath.has(path) && byPath.get(path) != null) values[attrOf(it.node, 'id')] = byPath.get(path);
      else if (alias !== path && byPath.has(alias) && byPath.get(alias) != null) values[attrOf(it.node, 'id')] = byPath.get(alias);
      else {
        // A field of the table's current row (Элементы.Таблица.ТекущиеДанные.Поле): the first row of its data.
        const cur = /^(?:элементы|items)\.([^.]+)\.(?:текущиеданные|currentdata)\.([^.]+)$/.exec(path);
        const table = cur && items.get(cur[1]);
        const tdp = table && el1(table.node, 'DataPath');
        const rows = tdp && state ? Object.entries(state).find(([k]) => k.toLowerCase() === unesc(textOf(tdp)).trim().toLowerCase()) : null;
        const row = rows && Array.isArray(rows[1]) && rows[1][0] && typeof rows[1][0] === 'object' ? rows[1][0] : null;
        const cell = row ? Object.entries(row).find(([k]) => k.toLowerCase() === cur[2]) : null;
        if (cell && cell[1] != null && typeof cell[1] !== 'object') values[attrOf(it.node, 'id')] = named(cell[1]) || stateText(cell[1]);
      }
    }
  }
  // Item id -> name, for the interactive preview's events.
  const ids = {};
  for (const it of items.values()) ids[attrOf(it.node, 'id')] = attrOf(it.node, 'name');
  return { xml: serializeXml(doc), marks, members, values, ids, pages, tables: tableRows() };

  // The rows of the form's tables from the data (a collection at the table's
  // path) with each row's conditional appearance by column:
  //   { tableId: { name, path, columns: [{ id, name, field }], rows: [{...}], texts: [{ colId: text }], appearance: [{ colId: { TextColor, BackColor, ReadOnly, Visible } }] } }
  // A column's value in a row: the field (a standard one also as LineNumber ->
  // НомерСтроки), or an attribute of the object a field refers to (Номенклатура.Код).
  function rowCell(row, field) {
    const get = (obj, name) => { const k = Object.keys(obj || {}).find((x) => x.toLowerCase() === name.toLowerCase()); return k === undefined ? undefined : obj[k]; };
    const l = field.toLowerCase();
    let v = get(row, field);
    if (v === undefined && OVERLAY_STD_ATTRS[l]) v = get(row, OVERLAY_STD_ATTRS[l]);
    if (v === undefined && l.includes('.') && currentObjects) {
      const [head, ...rest] = l.split('.');
      const ref = get(row, head);
      const o = typeof ref === 'string' ? currentObjects.get(canonRef(ref)) : null;
      const a = rest.join('.');
      if (o) v = o.has(a) ? o.get(a) : OVERLAY_STD_ATTRS[a] && o.has(OVERLAY_STD_ATTRS[a]) ? o.get(OVERLAY_STD_ATTRS[a]) : undefined;
    }
    return v;
  }

  function tableRows() {
    const out = {};
    if (!currentValues) return out;
    for (const it of items.values()) {
      if (it.node.name !== 'Table') continue;
      const dp = el1(it.node, 'DataPath');
      const path = dp ? unesc(textOf(dp)).trim() : '';
      const rows = path ? currentValues.get(path.toLowerCase()) : null;
      if (!Array.isArray(rows)) continue;
      // group: the id of the column group a column is in (its header spans the
      // group's visible columns); hidden: Visible = false after the effects.
      const columns = [];
      (function walk(n, group) {
        for (const c of els(el1(n, 'ChildItems') || { children: [] })) {
          const cdp = el1(c, 'DataPath');
          const cpath = cdp ? unesc(textOf(cdp)).trim() : '';
          const vis = el1(c, 'Visible');
          const hidden = !!vis && textOf(vis).trim() === 'false';
          if (cpath.toLowerCase().startsWith(path.toLowerCase() + '.')) columns.push({ id: attrOf(c, 'id'), name: attrOf(c, 'name'), field: cpath.slice(path.length + 1), group, hidden });
          walk(c, c.name === 'ColumnGroup' ? attrOf(c, 'id') : group);
        }
      })(it.node, null);
      const named = (v) => { const o = typeof v === 'string' && currentObjects ? currentObjects.get(canonRef(v)) : null; return o && o.has('наименование') ? String(o.get('наименование')) : null; };
      const rules = caRules.filter((r) => r.fields.some((f) => columns.some((c) => c.name.toLowerCase() === String(f).toLowerCase())));
      const appearance = rows.map((row) => {
        const look = {};
        if (!rules.length) return look;
        currentRowCtx = { prefix: path.toLowerCase(), row };
        try {
          for (const rule of rules) {
            const holds = rule.filter !== undefined ? readXmlFilter(rule.filter)
              : !(rule.cond && rule.cond.length) && rule.filterItems.map((f) => emptyComparison(f.left, BSL_CMP[String(f.cmp).toLowerCase()] || null, f.right)).every((x) => x === true);
            if (holds !== true) continue;
            for (const f of rule.fields) {
              const col = columns.find((c) => c.name.toLowerCase() === String(f).toLowerCase());
              if (!col) continue;
              const cell = look[col.id] || (look[col.id] = {});
              for (const a of rule.appearance) {
                const tag = APPEARANCE[normRu(a.name)];
                if (tag) cell[tag] = a.valueNode ? unesc(textOf(a.valueNode).trim()) : String(a.value);
              }
            }
          }
        } finally { currentRowCtx = null; }
        return look;
      });
      out[attrOf(it.node, 'id')] = {
        name: attrOf(it.node, 'name'), path, columns, rows,
        texts: rows.map((row) => Object.fromEntries(columns.map((c) => {
          const v = rowCell(row, c.field);
          return [c.id, v === undefined ? '' : named(v) || stateText(v)];
        }))),
        appearance,
      };
    }
    return out;
  }

  function ensureChildItems(parent) {
    let ci = el1(parent, 'ChildItems');
    if (!ci) {
      ci = { type: 'el', name: 'ChildItems', attrs: [], children: [] };
      const events = el1(parent, 'Events');
      if (parent.name === 'Form') {
        const at = form.children.findIndex((c) => c.type === 'el' && ['Attributes', 'Commands', 'Parameters', 'CommandInterface', 'BaseForm'].includes(c.name));
        if (at >= 0) form.children.splice(at, 0, ci); else form.children.push(ci);
      } else if (events) parent.children.splice(parent.children.indexOf(events) + 1, 0, ci);
      else parent.children.push(ci);
    }
    return ci;
  }

  function insertItem(node, parentName, beforeName) {
    const parentRec = parentName && parentName !== '(форма)' ? items.get(parentName.toLowerCase()) : null;
    const parent = parentRec ? parentRec.node : form;
    const ci = ensureChildItems(parent);
    const before = beforeName ? items.get(beforeName.toLowerCase()) : null;
    const at = before ? ci.children.indexOf(before.node) : -1;
    if (at >= 0) ci.children.splice(at, 0, node); else ci.children.push(node);
    if (holders) {
      holders.set(node, ci);
      if (!holders.has(ci)) holders.set(ci, parent);
    }
    return parent;
  }

  // The form's buttons by the command they run (form command name, lower case -> item names), built once.
  function buttonsOf() {
    if (buttons) return buttons;
    buttons = new Map();
    for (const [lname, it] of items) {
      const cn = el1(it.node, 'CommandName');
      const m = cn ? /^form\.command\.(.+)$/.exec(textOf(cn).trim().toLowerCase()) : null;
      if (m) buttons.set(m[1], (buttons.get(m[1]) || []).concat(lname));
    }
    return buttons;
  }

  // The element holding a node, found once per form and kept as items move.
  function detach(node) {
    if (!holders) {
      holders = new Map();
      (function walk(n) { for (const c of n.children) if (c.type === 'el') { holders.set(c, n); walk(c); } })(form);
    }
    const holder = holders.get(node);
    const i = holder ? holder.children.indexOf(node) : -1;
    if (i >= 0) holder.children.splice(i, 1);
  }

  // The page each Pages shows after the code (`pages`: Pages id -> page id);
  // the preview switches to it, the XML stays as it is.
  function applyCurrentPages() {
    for (const [lname, page] of currentPages) {
      const target = items.get(page.toLowerCase());
      if (target) pages[attrOf(items.get(lname).node, 'id')] = attrOf(target.node, 'id');
    }
  }

  function applyEffects() {
    const effects = (report ? report.effects : []).map(russianEffect);
    // Item id|property tag -> its Form.xml node (null: absent) once the code set it.
    const originals = new Map();
    // Final kind and properties of created items decide their XML tag.
    const created = new Map();
    for (const e of effects) if (e.op === 'addItem') created.set(e.name.toLowerCase(), { effect: e, kind: null });
    for (const e of effects) {
      if (e.op === 'setProp' && normRu(e.prop) === 'вид' && created.has(e.item.toLowerCase())) created.get(e.item.toLowerCase()).kind = e.value;
    }
    // Commands first: buttons take their titles from them.
    const commands = el1(form, 'Commands') || (() => {
      const c = { type: 'el', name: 'Commands', attrs: [], children: [] };
      form.children.push(c);
      return c;
    })();
    const commandNodes = new Map();
    for (const e of effects) {
      if (e.op === 'addCommand') memberMark('commands', e.name, originOf(e), 'добавлена кодом ← ' + e.src + cond(e), e.cond.length > 0);
      if (e.op === 'addCommand' && !commandNodes.has(e.name.toLowerCase())) {
        const c = { type: 'el', name: 'Command', attrs: [['name', esc(e.name)], ['id', String(nextId++)]], children: [] };
        commands.children.push(c);
        commandNodes.set(e.name.toLowerCase(), c);
      }
      if (e.op === 'setCommandProp' && commandNodes.has(e.command.toLowerCase()) && /^заголовок$|^title$/i.test(e.prop) && !e.cond.length && !e.alts) {
        const v = xmlValue(e.value);
        if (typeof v === 'string') setProperty(commandNodes.get(e.command.toLowerCase()), 'Title', null, v, null);
      }
      // A command's action: on the command, and noted on its buttons.
      if (e.op === 'setCommandProp' && /^(действие|action)$/i.test(e.prop)) {
        const handler = unquote(e.value);
        const cmd = commandNodes.get(e.command.toLowerCase()) || els(commands, 'Command').find((c) => String(attrOf(c, 'name')).toLowerCase() === e.command.toLowerCase());
        if (cmd && handler && !e.cond.length) {
          const old = el1(cmd, 'Action');
          const action = { type: 'el', name: 'Action', attrs: [], children: [{ type: 'text', value: esc(handler) }] };
          if (old) cmd.children[cmd.children.indexOf(old)] = action; else cmd.children.push(action);
        }
        const lcommand = e.command.toLowerCase();
        for (const lname of new Set([lcommand, ...(buttonsOf().get(lcommand) || [])])) {
          if (items.has(lname)) mark(lname, originOf(e), 'действие команды ' + e.command + ' = ' + (handler || e.value) + ' ← ' + e.src + cond(e), e.cond.length > 0, e);
        }
      }
    }
    for (const e of effects) {
      switch (e.op) {
        case 'addAttribute':
          memberMark('attributes', e.path ? e.path + '.' + e.name : e.name, originOf(e), 'добавлен кодом ← ' + e.src + cond(e), e.cond.length > 0);
          addAttribute(e);
          break;
        case 'setAttributeValueType': setAttributeValueType(e); break;
        case 'addItem': {
          if (items.has(e.name.toLowerCase())) break;
          // Элементы.X of an item the form does not have fails before Добавить runs (Поле объекта не обнаружено):
          // nothing is added, nor what the code puts into it. An unknown parent (⟨…⟩) still goes to the form.
          if (e.parent && e.parent !== '(форма)' && !/^⟨/.test(e.parent) && !items.has(String(e.parent).toLowerCase())) break;
          const c = created.get(e.name.toLowerCase());
          let tag = e.groupKind || TYPE_TAG[e.itemType] || 'UsualGroup';
          const kindMatch = c && c.kind && /^([\p{L}]+)\.([\p{L}]+)$/u.exec(c.kind);
          if (kindMatch && TAG_ENUM[kindMatch[1].toLowerCase()]) tag = ENUMS[kindMatch[1].toLowerCase()][kindMatch[2].toLowerCase()] || kindTag(kindMatch[1], kindMatch[2]) || tag;
          const node = { type: 'el', name: tag, attrs: [['name', esc(e.name)], ['id', String(nextId++)]], children: [] };
          if (tag === 'Button') {
            const cmd = commandNodes.has(e.name.toLowerCase()) ? 'Form.Command.' + e.name : null;
            if (cmd) node.children.push(propertyNode('CommandName', null, cmd));
          }
          insertItem(node, e.parent, e.before);
          items.set(e.name.toLowerCase(), { node, parent: null, inTable: false });
          // A table the code adds gets what the Designer writes for one: its context menu, command bar and
          // additions (search string, view status, search control), so the preview places its bar.
          if (tag === 'Table') {
            const companion = (name, suffix, source) => {
              const item = { type: 'el', name, attrs: [['name', esc(e.name + suffix)], ['id', String(nextId++)]], children: [] };
              if (source) item.children.push({ type: 'el', name: 'AdditionSource', attrs: [], children: [
                { type: 'el', name: 'Item', attrs: [], children: [{ type: 'text', value: esc(e.name) }] },
                { type: 'el', name: 'Type', attrs: [], children: [{ type: 'text', value: source }] }] });
              node.children.push(item);
              items.set((e.name + suffix).toLowerCase(), { node: item, parent: node, inTable: true });
            };
            companion('ContextMenu', 'КонтекстноеМеню');
            companion('AutoCommandBar', 'КоманднаяПанель');
            companion('SearchStringAddition', 'СтрокаПоиска', 'SearchStringRepresentation');
            companion('ViewStatusAddition', 'СостояниеПросмотра', 'ViewStatusRepresentation');
            companion('SearchControlAddition', 'УправлениеПоиском', 'SearchControl');
          }
          // A submenu of the form that received items shows it too: its new
          // children sit in a collapsed menu. A group is not marked, its new
          // items are seen in it.
          const host = e.parent && items.get(String(e.parent).toLowerCase());
          if (host && host.node.name === 'Popup' && !created.has(String(e.parent).toLowerCase())) {
            mark(e.parent, originOf(e), (e.bsp ? 'команда БСП: ' + (e.title || e.name) : 'добавлен элемент ' + e.name) + ' ← ' + e.src, e.cond.length > 0, e);
          }
          mark(e.name, originOf(e), (e.bsp ? 'команда БСП «' + e.bsp + '»' : 'добавлен кодом') + ' ← ' + e.src + cond(e), e.cond.length > 0, e);
          break;
        }
        case 'move': {
          const it = items.get(String(e.item).toLowerCase());
          if (!it || /^⟨/.test(e.parent)) break;
          detach(it.node);
          insertItem(it.node, e.parent, e.before);
          mark(e.item, originOf(e), 'перемещён в ' + e.parent + ' ← ' + e.src + cond(e), e.cond.length > 0, e);
          break;
        }
        // Removed by the code: gone from the form, or marked when it is removed only under a condition.
        case 'removeItem': {
          const it = items.get(String(e.item).toLowerCase());
          if (!it) break;
          if (e.cond.length) { mark(e.item, originOf(e), 'удаляется' + cond(e) + ' ← ' + e.src, true, e); break; }
          detach(it.node);
          items.delete(String(e.item).toLowerCase());
          break;
        }
        case 'setAction': {
          const it = items.get(String(e.item).toLowerCase());
          if (!it) break;
          const known = e.handler && !/^⟨/.test(e.handler);
          if (known && !e.cond.length) {
            let events = el1(it.node, 'Events');
            if (!events) {
              events = { type: 'el', name: 'Events', attrs: [], children: [] };
              const ci = el1(it.node, 'ChildItems');
              if (ci) it.node.children.splice(it.node.children.indexOf(ci), 0, events); else it.node.children.push(events);
            }
            const name = EVENT_EN[normRu(e.event)] || e.event;
            const old = els(events, 'Event').find((ev) => attrOf(ev, 'name') === name && !attrOf(ev, 'callType'));
            const ev = { type: 'el', name: 'Event', attrs: [['name', esc(name)]], children: [{ type: 'text', value: esc(e.handler) }] };
            if (old) events.children[events.children.indexOf(old)] = ev; else events.children.push(ev);
          }
          mark(e.item, originOf(e), 'обработчик ' + e.event + ': ' + (e.handler || '?') + ' ← ' + e.src + cond(e), e.cond.length > 0, e);
          break;
        }
        case 'setFormProp': {
          // The form's own properties (ТолькоПросмотр, Заголовок).
          const prop = resolveProperty(dict, 'Form', e.prop);
          const value = prop ? ownSpelling(xmlValue(e.value, prop.def && prop.def.kind, prop.def && prop.def.type), prop.def) : null;
          if (prop && value != null && !e.cond.length && !e.alts) setProperty(form, prop.tag, prop.def, value, dict);
          break;
        }
        case 'setProp': {
          const it = items.get(String(e.item).toLowerCase());
          if (!it) break;
          if (/^(текущаястраница|currentpage)$/.test(normRu(e.prop)) && it.node.name === 'Pages') {
            // The page shown: applied after all effects, the last one wins.
            const page = String(e.value).replace(/^(Элементы|Items)\./i, '');
            const known = items.has(page.toLowerCase());
            const note = 'Текущая страница = ' + page + ' ← ' + e.src + cond(e);
            if (known && !e.cond.length && !e.alts) currentPages.set(String(e.item).toLowerCase(), page);
            mark(e.item, originOf(e), (known && !e.cond.length && !e.alts ? '' : 'по условию: ') + note, e.cond.length > 0, e);
            break;
          }
          const isKind = normRu(e.prop) === 'вид';
          const prop = isKind ? null : resolveProperty(dict, it.node.name, e.prop);
          let value = prop ? ownSpelling(xmlValue(e.value, prop.def && prop.def.kind, prop.def && prop.def.type), prop.def) : null;
          // Кнопка.ИмяКоманды = "Записать" names the form's command, as Form.xml does with Form.Command.
          if (prop && prop.tag === 'CommandName' && typeof value === 'string' && value && !value.includes('.')) value = 'Form.Command.' + value;
          if (prop && prop.tag === 'ChoiceList' && Array.isArray(e.list)) value = { choices: e.list };
          // Новая.Отображение = Элементы.Образец.Отображение: the other item's own value in Form.xml
          // (absent there: the default, so absent here too).
          const like = prop && value == null ? /^⟨(?:Элементы|Items)\.([\p{L}\d_]+)\.([\p{L}\d_]+)⟩$/u.exec(String(e.value)) : null;
          const sample = like && normRu(like[2]) === normRu(e.prop) ? items.get(like[1].toLowerCase()) : null;
          const alike = !!sample && sample.node !== it.node && sample.node.name === it.node.name;
          const note = e.prop + ' = ' + e.value + ' ← ' + e.src + cond(e);
          // The property as Form.xml has it, before the code changed it.
          const key = it.node === form ? '' : attrOf(it.node, 'id') + '|' + (prop ? prop.tag : '');
          // An item the code adds is drawn although its creation has conditions;
          // a property set under no other conditions comes with it. Dropped, the
          // created EDI status panel kept the defaults of its dozens of hidden
          // groups and pushed the whole form below the window.
          const made = created.get(String(e.item).toLowerCase());
          const withItem = !!made && e.cond.every((c) => made.effect.cond.includes(c));
          if (!isKind && prop && (value != null || alike) && (!e.cond.length || withItem) && !e.alts) {
            if (!originals.has(key)) { const was = el1(it.node, prop.tag); originals.set(key, was ? JSON.parse(JSON.stringify(was)) : null); }
            if (alike) copyProperty(sample.node, it.node, prop.tag, dict); else setProperty(it.node, prop.tag, prop.def, value, dict);
            mark(e.item, originOf(e), note, false, e);
          } else {
            // A later assignment the analysis cannot decide overrides what the code set
            // before it: the value is unknown, so the form's own one is shown.
            if (!isKind && prop && originals.has(key)) {
              const was = originals.get(key);
              const cur = el1(it.node, prop.tag);
              if (cur && was) it.node.children[it.node.children.indexOf(cur)] = JSON.parse(JSON.stringify(was));
              else if (cur) it.node.children.splice(it.node.children.indexOf(cur), 1);
              originals.delete(key);
            }
            mark(e.item, originOf(e), (isKind ? '' : prop && (value != null || alike) ? 'по условию: ' : 'не применено: ') + note, e.cond.length > 0, e);
          }
          break;
        }
        default: break;
      }
    }
  }

  function addAttribute(e) {
    let attrs = el1(form, 'Attributes');
    if (!attrs) { attrs = { type: 'el', name: 'Attributes', attrs: [], children: [] }; form.children.push(attrs); }
    const type = typeXml(e.type);
    const typeNode = type ? parseXml('<Type>' + type + '</Type>').children[0] : null;
    // The title the code gave (a resource's synonym): a field without its own title shows it.
    const own = [e.title && !/⟨/.test(e.title) ? propertyNode('Title', null, e.title) : null, typeNode].filter(Boolean);
    const named = (list, tag, name) => els(list, tag).find((a) => String(attrOf(a, 'name') || '').toLowerCase() === String(name).toLowerCase());
    if (e.path) {
      // A column of a form attribute (a value table: «Таблица») or of its
      // collection (a tabular section of the object: «Объект.Товары»).
      const owner = e.path.split('.')[0];
      const ownerNode = named(attrs, 'Attribute', owner);
      if (!ownerNode) return;
      let columns = el1(ownerNode, 'Columns');
      if (!columns) { columns = { type: 'el', name: 'Columns', attrs: [], children: [] }; ownerNode.children.push(columns); }
      let holder = columns;
      if (e.path.includes('.')) {
        const table = e.path.toLowerCase();
        holder = els(columns, 'AdditionalColumns').find((a) => String(attrOf(a, 'table') || '').toLowerCase() === table);
        if (!holder) { holder = { type: 'el', name: 'AdditionalColumns', attrs: [['table', esc(e.path)]], children: [] }; columns.children.push(holder); }
      }
      if (named(holder, 'Column', e.name)) return;
      holder.children.push({ type: 'el', name: 'Column', attrs: [['name', esc(e.name)], ['id', String(nextId++)]], children: own });
      return;
    }
    if (named(attrs, 'Attribute', e.name)) return;
    attrs.children.push({ type: 'el', name: 'Attribute', attrs: [['name', esc(e.name)], ['id', String(nextId++)]], children: own });
  }

  // The value type of a value list attribute the code set: its Settings, as Form.xml keeps it.
  function setAttributeValueType(e) {
    const attrs = el1(form, 'Attributes');
    const node = attrs && els(attrs, 'Attribute').find((a) => String(attrOf(a, 'name') || '').toLowerCase() === String(e.name).toLowerCase());
    const type = node && typeXml(e.type);
    if (!type) return;
    const declared = el1(node, 'Type');
    if (declared && !/ValueListType/.test(textOf(declared))) return;
    const settings = parseXml('<Settings xsi:type="v8:TypeDescription">' + type + '</Settings>').children[0];
    const old = el1(node, 'Settings');
    if (old) node.children[node.children.indexOf(old)] = settings;
    else node.children.push(settings);
  }

  function applyConditionalAppearance(rules) {
    for (const rule of rules) {
      for (const field of rule.fields) {
        const it = items.get(String(field).toLowerCase());
        if (!it) continue;
        const origin = rule.origin === 'ca' ? 'ca' : rule.origin === 'code' ? 'code' : 'ext:' + rule.origin;
        const desc = rule.appearance.map((a) => a.name + '=' + a.value).join(', ');
        if (it.inTable) { mark(field, origin, 'условное оформление строк: ' + desc + ' ← ' + rule.src, false, rule.effect); continue; }
        if (rule.holds !== true) {
          mark(field, origin, 'условное оформление' + (rule.holds === null ? ' (условие не вычисляется)' : ' (не выполняется для нового объекта)') + ': ' + desc + ' ← ' + rule.src, false, rule.effect);
          continue;
        }
        for (const a of rule.appearance) {
          const tag = APPEARANCE[normRu(a.name)];
          // XML text as written (escaped): propertyNode escapes it again.
          let value = a.valueNode ? unesc(textOf(a.valueNode).trim()) : xmlValue(a.value);
          if (a.valueNode && tag === 'Font') {
            const f = a.valueNode;
            value = { font: Object.fromEntries(f.attrs.filter(([k]) => !k.startsWith('xsi:'))) };
          }
          if (!tag || value == null || value === '') continue;
          setProperty(it.node, tag, null, value, dict);
        }
        mark(field, origin, 'условное оформление применено: ' + desc + ' ← ' + rule.src, false, rule.effect);
      }
    }
  }
}
