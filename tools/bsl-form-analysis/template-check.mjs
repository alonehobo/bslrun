// Spreadsheet templates the code of a module reads (static-check.mjs adds these errors to a module's):
//   - ПолучитьМакет("Имя") of an object (bare in its object and manager modules, ЭтотОбъект.ПолучитьМакет,
//     Документы.Заказ.ПолучитьМакет) names a template of the object;
//   - Макет.ПолучитьОбласть("Имя") (and "Строки|Колонки") a named area of the spreadsheet template;
//   - Область.Параметры.Имя a parameter of the area: a parameter cell, a name in [ ] of a template cell,
//     a detail parameter;
//   - an area put to a document whose parameters the method sets one by one but not all of them: a parameter
//     left empty (a warning, kind 'data').
// A variable is followed only when every assignment of the method gives it the same template or area and it
// is not handed to another method; a module's variables and parameters are not followed.
//
// templateUsage(index, { rel, owner, kind: moduleKind(rel), source }) -> [error]

import { parseXml } from './form-overlay.mjs';

const TPL_MANAGERS = {
  'документы': 'Documents', 'documents': 'Documents', 'справочники': 'Catalogs', 'catalogs': 'Catalogs',
  'обработки': 'DataProcessors', 'dataprocessors': 'DataProcessors', 'отчеты': 'Reports', 'reports': 'Reports',
  'регистрысведений': 'InformationRegisters', 'informationregisters': 'InformationRegisters',
  'регистрынакопления': 'AccumulationRegisters', 'accumulationregisters': 'AccumulationRegisters',
  'регистрыбухгалтерии': 'AccountingRegisters', 'accountingregisters': 'AccountingRegisters',
  'регистрырасчета': 'CalculationRegisters', 'calculationregisters': 'CalculationRegisters',
  'планывидовхарактеристик': 'ChartsOfCharacteristicTypes', 'chartsofcharacteristictypes': 'ChartsOfCharacteristicTypes',
  'планысчетов': 'ChartsOfAccounts', 'chartsofaccounts': 'ChartsOfAccounts',
  'планывидоврасчета': 'ChartsOfCalculationTypes', 'chartsofcalculationtypes': 'ChartsOfCalculationTypes',
  'бизнеспроцессы': 'BusinessProcesses', 'businessprocesses': 'BusinessProcesses', 'задачи': 'Tasks', 'tasks': 'Tasks',
  'планыобмена': 'ExchangePlans', 'exchangeplans': 'ExchangePlans', 'журналыдокументов': 'DocumentJournals', 'documentjournals': 'DocumentJournals',
};
const TPL_KIND_NAMES = { Documents: 'Документ', Catalogs: 'Справочник', DataProcessors: 'Обработка', Reports: 'Отчет', InformationRegisters: 'РегистрСведений',
  AccumulationRegisters: 'РегистрНакопления', AccountingRegisters: 'РегистрБухгалтерии', CalculationRegisters: 'РегистрРасчета',
  ChartsOfCharacteristicTypes: 'ПланВидовХарактеристик', ChartsOfAccounts: 'ПланСчетов', ChartsOfCalculationTypes: 'ПланВидовРасчета',
  BusinessProcesses: 'БизнесПроцесс', Tasks: 'Задача', ExchangePlans: 'ПланОбмена', DocumentJournals: 'ЖурналДокументов' };
const TPL_GET = new Set(['получитьмакет', 'gettemplate']);
const TPL_AREA = new Set(['получитьобласть', 'getarea']);
const TPL_PARAMS = new Set(['параметры', 'parameters']);
const TPL_OUTPUT = new Set(['вывести', 'put', 'присоединить', 'join']);
const TPL_NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;

// The templates of an object: lower name -> { name, rel, type }; null when its description is not at hand.
function tplObjectTemplates(index, dir, name) {
  const src = index.source;
  const owners = ['', ...(src.extensions || [])];
  let found = false;
  const out = new Map();
  for (const o of owners) {
    const text = src.read(o, dir + '/' + name + '.xml');
    if (text == null) continue;
    found = true;
    const at = text.indexOf('<ChildObjects>');
    if (at < 0) continue;
    for (const m of text.slice(at).matchAll(/<Template>([^<]+)<\/Template>/g)) {
      const t = m[1].trim();
      if (out.has(t.toLowerCase())) continue;
      const desc = src.read(o, dir + '/' + name + '/Templates/' + t + '.xml') || '';
      out.set(t.toLowerCase(), { name: t, rel: dir + '/' + name + '/Templates/' + t + '/Ext/Template.xml', owner: o, type: (/<TemplateType>([^<]+)</.exec(desc) || [])[1] || '' });
    }
  }
  return found ? out : null;
}

const tplKids = (el, name) => (el ? el.children.filter((c) => c.type === 'el' && c.name.replace(/^\w+:/, '') === name) : []);
const tplKid = (el, name) => tplKids(el, name)[0] || null;
const tplText = (el) => (el ? el.children.map((c) => (c.type === 'text' ? c.value : c.type === 'el' ? tplText(c) : '')).join('') : '');
const tplInt = (el, d) => { const n = parseInt(tplText(el), 10); return Number.isFinite(n) ? n : d; };

// A spreadsheet template's named areas and the parameters of its cells:
// { areas: lower -> { name, type, br, er, bc, ec }, cells: [{ row, col, names: [lower], detail: [lower] }], names: Set }.
function tplSpreadsheet(xml) {
  const root = parseXml(xml);
  const doc = root.children.find((c) => c.type === 'el' && /(^|:)document$/.test(c.name));
  if (!doc) return null;
  const formats = tplKids(doc, 'format').map((f) => tplText(tplKid(f, 'fillType')).trim());
  const areas = new Map();
  for (const item of tplKids(doc, 'namedItem')) {
    const name = tplText(tplKid(item, 'name')).trim();
    if (!name) continue;
    const area = tplKid(item, 'area');
    if (!area) { areas.set(name.toLowerCase(), { name, type: 'Drawing' }); continue; }
    areas.set(name.toLowerCase(), { name, type: tplText(tplKid(area, 'type')).trim() || 'Rows', br: tplInt(tplKid(area, 'beginRow'), -1), er: tplInt(tplKid(area, 'endRow'), -1),
      bc: tplInt(tplKid(area, 'beginColumn'), -1), ec: tplInt(tplKid(area, 'endColumn'), -1) });
  }
  const cells = [];
  const names = new Set();
  const orig = new Map();
  for (const item of tplKids(doc, 'rowsItem')) {
    const row = tplInt(tplKid(item, 'index'), -1);
    let col = 0;
    for (const group of tplKids(tplKid(item, 'row'), 'c')) {
      const i = tplKid(group, 'i');
      if (i) col = tplInt(i, col);
      const content = tplKid(group, 'c');
      if (content) {
        const fill = formats[tplInt(tplKid(content, 'f'), 0) - 1] || '';
        const cell = { row, col, names: [], detail: [] };
        const param = tplText(tplKid(content, 'parameter')).trim();
        if (param) { cell.names.push(param.toLowerCase()); orig.set(param.toLowerCase(), param); }
        if (fill === 'Template') {
          for (const it of tplKids(tplKid(content, 'tl'), 'item')) {
            for (const m of tplText(tplKid(it, 'content')).matchAll(/\[([^[\]]+)\]/g)) {
              const n = m[1].trim();
              if (n && !/^\d+$/.test(n) && n[0] !== '&') { cell.names.push(n.toLowerCase()); orig.set(n.toLowerCase(), n); }
            }
          }
        }
        const detail = tplText(tplKid(content, 'detailParameter')).trim();
        if (detail) cell.detail.push(detail.toLowerCase());
        if (cell.names.length || cell.detail.length) { cells.push(cell); for (const n of [...cell.names, ...cell.detail]) names.add(n); }
      }
      col++;
    }
  }
  return { areas, cells, names, orig, xml };
}

// The cells of an area (or of the intersection of a rows and a columns area); null when not known.
function tplAreaCells(sheet, areaNames) {
  const parts = areaNames.map((n) => sheet.areas.get(n.toLowerCase()));
  if (parts.some((a) => !a || a.type === 'Drawing')) return null;
  // Rows areas only: a column's index depends on the column set of its row (columnsID), which columns and
  // rectangles of a template with several sets do not follow here.
  const inside = (a, c) => (a.type === 'Rows' ? a.br >= 0 && c.row >= a.br && c.row <= a.er : null);
  if (parts.some((a) => inside(a, { row: 0, col: 0 }) == null)) return null;
  return sheet.cells.filter((c) => parts.every((a) => inside(a, c)));
}

export function templateUsage(index, { rel, owner = '', kind, mod }) {
  if (!mod || !kind) return [];
  const out = [];
  const src = mod.source || '';
  const cache = new Map();
  const templatesOf = (dir, name) => {
    const key = dir + '/' + name;
    if (!cache.has(key)) cache.set(key, tplObjectTemplates(index, dir, name));
    return cache.get(key);
  };
  const sheets = new Map();
  const sheetOf = (t) => {
    if (!sheets.has(t.rel)) {
      let sheet = null;
      if (!t.type || /SpreadsheetDocument/.test(t.type)) {
        const xml = index.source.read(t.owner, t.rel);
        if (xml && /<document[\s>]/.test(xml.slice(0, 4000))) { try { sheet = tplSpreadsheet(xml); } catch { sheet = null; } }
      }
      sheets.set(t.rel, sheet);
    }
    return sheets.get(t.rel);
  };
  const ownBare = (kind.kind === 'object' || kind.kind === 'manager') && kind.dir && !mod.methods.has('получитьмакет') && !mod.methods.has('gettemplate');
  const report = (node, message, errKind, method) => {
    let col = 1, endCol = 0;
    if (node.s != null) {
      const bol = src.lastIndexOf('\n', node.s - 1) + 1;
      col = node.s - bol + 1;
      const eol = src.indexOf('\n', node.s);
      endCol = Math.min(node.en ?? node.s + 1, eol < 0 ? src.length : eol) - bol + 1;
    }
    out.push({ message, line: node.line || 1, col, endCol, method: method ? method.name : '', kind: errKind, source: 'config', path: rel });
  };
  const strArg = (call) => (call.args.length === 1 && call.args[0] && call.args[0].t === 'lit' && call.args[0].v && call.args[0].v.k === 'str' ? String(call.args[0].v.v) : null);

  // The object a ПолучитьМакет call is of: { dir, name } or null.
  const getterOwner = (call) => {
    const c = call.callee;
    if (c.t === 'id' && TPL_GET.has(c.lname)) return ownBare ? { dir: kind.dir, name: kind.name } : null;
    if (c.t !== 'member' || !TPL_GET.has(c.lname)) return null;
    const o = c.obj;
    if (o.t === 'id' && (o.lname === 'этотобъект' || o.lname === 'thisobject') && kind.kind === 'object') return { dir: kind.dir, name: kind.name };
    if (o.t === 'member' && o.obj.t === 'id' && TPL_MANAGERS[o.obj.lname]) return { dir: TPL_MANAGERS[o.obj.lname], name: o.name };
    return null;
  };

  const methods = [...mod.methods.values()].filter((m) => !m.lname.includes('#'));
  if (mod.body && mod.body.length) methods.push({ name: '', lname: '', params: [], body: mod.body, line: 1 });
  const moduleVars = new Set((mod.vars || []).map((v) => v.lname));
  for (const method of methods) {
    let body;
    try { body = method.body; } catch { continue; }
    if (!body || !body.length) continue;
    // Every node with its parent.
    const nodes = [];
    const walk = (node, parent) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { for (const x of node) walk(x, parent); return; }
      if (node.t) nodes.push({ node, parent });
      for (const k of Object.keys(node)) {
        if (k === 'module' || k === 'v') continue;
        const v = node[k];
        if (v && typeof v === 'object') walk(v, node.t ? node : parent);
      }
    };
    walk(body, null);
    const params = new Set(method.params.map((p) => p.lname));
    // Local variables: their assignments; a loop's variable or one handed to a method is not followed.
    const assigns = new Map();
    const lost = new Set();
    for (const { node, parent } of nodes) {
      if (node.t === 'assign' && node.target.t === 'id') (assigns.get(node.target.lname) || assigns.set(node.target.lname, []).get(node.target.lname)).push(node);
      if ((node.t === 'foreach' || node.t === 'for') && node.lvar) lost.add(node.lvar);
      if (node.t === 'id' && parent && parent.t === 'call' && parent.callee !== node) {
        const callee = parent.callee;
        if (!(callee.t === 'member' && TPL_OUTPUT.has(callee.lname))) lost.add(node.lname);
      }
    }
    const env = new Map(); // lname -> value
    const valueOf = (e) => {
      if (!e) return null;
      if (e.t === 'paren') return valueOf(e.e);
      if (e.t === 'id') return env.get(e.lname) || null;
      if (e.t !== 'call') return null;
      const o = getterOwner(e);
      if (o) {
        const name = strArg(e);
        const list = name != null ? templatesOf(o.dir, o.name) : null;
        const t = list && list.get(name.toLowerCase());
        return t ? { k: 'tpl', t, key: 'tpl:' + t.rel } : null;
      }
      if (e.callee.t === 'member' && TPL_AREA.has(e.callee.lname)) {
        const base = valueOf(e.callee.obj);
        const name = base && base.k === 'tpl' ? strArg(e) : null;
        if (name == null) return null;
        const sheet = sheetOf(base.t);
        const parts = name.split('|');
        if (!sheet || !parts.every((p) => TPL_NAME.test(p) && sheet.areas.has(p.toLowerCase()))) return null;
        return { k: 'area', t: base.t, sheet, parts, name, key: 'area:' + base.t.rel + ':' + name.toLowerCase(), at: e };
      }
      return null;
    };
    for (let pass = 0; pass < 3; pass++) {
      for (const [l, list] of assigns) {
        if (params.has(l) || moduleVars.has(l) || lost.has(l)) continue;
        const values = list.map((a) => valueOf(a.value));
        if (values[0] && values.every((v) => v && v.key === values[0].key)) env.set(l, values[0]);
      }
    }
    const seen = new Set();
    const once = (node, message, k) => { const key = node.line + '|' + message; if (!seen.has(key)) { seen.add(key); report(node, message, k, method); } };
    const objectTitle = (o) => (TPL_KIND_NAMES[o.dir] || o.dir) + '.' + o.name;
    for (const { node, parent } of nodes) {
      if (node.t === 'call') {
        const o = getterOwner(node);
        const name = o ? strArg(node) : null;
        if (o && name != null) {
          const list = templatesOf(o.dir, o.name);
          if (list && !list.has(name.toLowerCase())) once(node, 'Макет "' + name + '" не найден у объекта ' + objectTitle(o), 'runtime');
          continue;
        }
        if (node.callee.t === 'member' && TPL_AREA.has(node.callee.lname)) {
          const base = valueOf(node.callee.obj);
          const area = base && base.k === 'tpl' ? strArg(node) : null;
          if (area == null) continue;
          const sheet = sheetOf(base.t);
          if (!sheet) continue;
          const parts = area.split('|');
          // R1C1:R2C2, R1:R2, C1 — an area by its coordinates.
          if (parts.length > 2 || !parts.every((p) => TPL_NAME.test(p)) || parts.some((p) => /^[RC]\d+(?:[RC]\d+)?$/i.test(p))) continue;
          const missing = parts.filter((p) => !sheet.areas.has(p.toLowerCase()));
          if (missing.length) once(node, 'Область "' + missing[0] + '" не найдена в макете ' + base.t.name, 'runtime');
        }
      }
      // Область.Параметры.Имя (not a method of the collection).
      if (node.t === 'member' && node.obj.t === 'member' && TPL_PARAMS.has(node.obj.lname) && !(parent && parent.t === 'call' && parent.callee === node)) {
        const v = valueOf(node.obj.obj);
        if (!v || v.k !== 'area') continue;
        const cells = tplAreaCells(v.sheet, v.parts);
        if (!cells) continue;
        const l = node.lname;
        if (cells.some((c) => c.names.includes(l) || c.detail.includes(l))) continue;
        const elsewhere = [...v.sheet.areas.values()].find((a) => a.type !== 'Drawing' && (tplAreaCells(v.sheet, [a.name]) || []).some((c) => c.names.includes(l) || c.detail.includes(l)));
        if (elsewhere) once(node, 'Параметр ' + node.name + ' не найден в области ' + v.name + ' макета ' + v.t.name + ' (он в области ' + elsewhere.name + ')', 'runtime');
        // A name the template holds otherwise (a picture's parameter) is not reported.
        else if (!v.sheet.names.has(l) && !new RegExp('>\\s*' + node.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*<', 'i').test(v.sheet.xml)) once(node, 'Параметр ' + node.name + ' не найден в области ' + v.name + ' макета ' + v.t.name, 'runtime');
      }
    }
    // Areas put to a document with some parameters set by name and some never.
    for (const [l, v] of env) {
      if (v.k !== 'area') continue;
      const cells = tplAreaCells(v.sheet, v.parts);
      if (!cells) continue;
      const wanted = new Map();
      for (const c of cells) for (const n of c.names) wanted.set(n, n);
      if (!wanted.size) continue;
      let open = false, put = false;
      const set = new Set();
      for (const { node, parent } of nodes) {
        if (node.t !== 'id' || node.lname !== l) continue;
        if (parent && parent.t === 'assign' && parent.target === node) continue;
        if (parent && parent.t === 'call' && parent.callee !== node) { put = true; continue; }
        if (parent && parent.t === 'member' && parent.obj === node && TPL_PARAMS.has(parent.lname)) {
          const use = nodes.find((x) => x.node.t === 'member' && x.node.obj === parent);
          const call = use && use.parent && use.parent.t === 'call' && use.parent.callee === use.node;
          if (use && !call) { set.add(use.node.lname); continue; }
        }
        open = true;
      }
      if (open || !put) continue;
      const left = [...wanted.keys()].filter((n) => !set.has(n));
      if (left.length) {
        const a = (assigns.get(l) || [])[0];
        const names = left.map((n) => v.sheet.orig.get(n) || n);
        once(a || v.at, 'Параметр' + (left.length > 1 ? 'ы' : '') + ' области ' + v.name + ' макета ' + v.t.name + ' не заполня' + (left.length > 1 ? 'ются' : 'ется') + ': ' + names.join(', '), 'data');
      }
    }
  }
  return out;
}
