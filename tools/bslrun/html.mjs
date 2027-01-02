// The result of a run as a page: a spreadsheet document with its look, tables and trees of values,
// objects as their properties and tabular sections. One file with nothing outside it.
import fs from 'node:fs';
import { lookRow } from '../bsl-form-analysis/bsl-tabdoc-look.mjs';
import { tabIs } from '../bsl-form-analysis/bsl-tabdoc.mjs';
import { CHART_CSS, chartSvg } from '../bsl-form-analysis/bsl-chart.mjs';
import { ganttSvg } from '../bsl-form-analysis/bsl-gantt.mjs';
import { hKnown, hRaw } from '../bsl-form-analysis/bsl-host.mjs';

const MAX_ROWS = 2000, MAX_NODES = 60000, MAX_DEPTH = 8, MAX_TEXT = 20000;
const RU_COLORS = JSON.parse(fs.readFileSync(new URL('./web-colors.json', import.meta.url), 'utf8'));
// Colours of Windows as its usual scheme has them; those of a style are the platform's own.
const WIN_COLORS = { windowbackground: '#fff', windowtext: '#000', windowframe: '#646464', buttonface: '#f0f0f0', buttontext: '#000', buttonshadow: '#a0a0a0', buttonhighlight: '#fff', highlight: '#0078d7', highlighttext: '#fff', graytext: '#6d6d6d', infobackground: '#ffffe1', infotext: '#000' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const COUNT = (n) => n.toLocaleString('ru-RU');

// ---------- spreadsheet document ----------
// The colours of the standard style reports are drawn with.
const STYLE_COLORS = { tooltipbackcolor: '#FFFAD9', tooltiptextcolor: '#000000', tableheaderbackcolor: '#F5F2DD', tableheadertextcolor: '#594304', tablefooterbackcolor: '#F5F2DD', tablefootertextcolor: '#594304', fieldselectionbackcolor: '#536AC2', fieldselectedtextcolor: '#FFFFFF', buttonbordercolor: '#B3AC86', fieldalternativebackcolor: '#F5FBF7', specialtextcolor: '#FF0000', reportheaderbackcolor: '#F4ECC5', reportgroup1backcolor: '#F8F2D8', reportgroup2backcolor: '#FBF9EC', reportlinecolor: '#CCC085', negativetextcolor: '#FF0000', bordercolor: '#7F9DB9', fieldbackcolor: '#FFFFFF', formbackcolor: '#FFFFFF' };
const RU_STYLES = { цветфонаподсказки: 'tooltipbackcolor', цветтекстаподсказки: 'tooltiptextcolor', цветфонашапкитаблицы: 'tableheaderbackcolor', цветтексташапкитаблицы: 'tableheadertextcolor',
  цветфонаподвалатаблицы: 'tablefooterbackcolor', цветтекстаподвалатаблицы: 'tablefootertextcolor', цветфонашапкиотчета: 'reportheaderbackcolor', цветфонагруппировкиотчета1: 'reportgroup1backcolor', цветфонагруппировкиотчета2: 'reportgroup2backcolor',
  цветлинииотчета: 'reportlinecolor', цветотрицательногочисла: 'negativetextcolor', цветособоготекста: 'specialtextcolor', цветрамки: 'bordercolor', цветфонаполя: 'fieldbackcolor', цветфонаформы: 'formbackcolor',
  цветфонавыделенияполя: 'fieldselectionbackcolor', цветтекставыделенияполя: 'fieldselectedtextcolor' };
function colorOf(v) {
  if (!v) return '';
  if (/^#[\da-f]{6}$/i.test(v)) return v;
  if (/^style:/.test(v)) return STYLE_COLORS[v.slice(6).toLowerCase()] || '';
  const own = /^ru:ЦветаСтиля\.(.+)$/i.exec(v);
  if (own) return STYLE_COLORS[RU_STYLES[own[1].toLowerCase()] || own[1].toLowerCase()] || '';
  const ru = /^ru:WebЦвета\.(.+)$/i.exec(v);
  const web = ru ? RU_COLORS[ru[1].toLowerCase()] || ru[1] : (/^(?:d\d+p\d+:|web:)(\w+)$/.exec(v) || [])[1];
  if (web && /^[a-z]+$/i.test(web)) return WIN_COLORS[web.toLowerCase()] || web.toLowerCase();
  return WIN_COLORS[((/^win:(\w+)$/.exec(v) || [])[1] || '').toLowerCase()] || '';
}
function lineOf(line, color) {
  if (!line || /^(None|НетЛинии)$/.test(line.s)) return '';
  const kind = /dot|точеч/i.test(line.s) ? 'dotted' : /dash|пунктир/i.test(line.s) ? 'dashed' : /double|двойн/i.test(line.s) ? 'double' : 'solid';
  return Math.min(5, kind === 'double' ? 3 : line.w) + 'px ' + kind + ' ' + (colorOf(color) || '#000');
}
function cellStyle(f, cell, spill) {
  const css = [];
  const font = f.font;
  if (font) css.push(`font:${font.i ? 'italic ' : ''}${font.b ? 'bold ' : ''}${font.size}pt/1.2 '${String(font.name).replace(/[^\p{L}\d \-]/gu, '')}',Arial,sans-serif`);
  if (font && (font.u || font.x)) css.push('text-decoration:' + [font.u && 'underline', font.x && 'line-through'].filter(Boolean).join(' '));
  for (const [side, name] of [['l', 'left'], ['t', 'top'], ['r', 'right'], ['b', 'bottom']]) { const b = lineOf(f[side], f.border); if (b) css.push('border-' + name + ':' + b); }
  const bg = colorOf(f.bg), fg = colorOf(f.fg);
  if (bg) css.push('background:' + bg);
  if (fg) css.push('color:' + fg);
  const ha = { center: 'center', right: 'right', justify: 'justify', left: 'left' }[String(f.ha || '').toLowerCase()] || (cell && (cell.num || (cell.value && cell.value.k === 'num')) ? 'right' : '');
  if (ha) css.push('text-align:' + ha);
  css.push('vertical-align:' + ({ center: 'middle', top: 'top' }[String(f.va || '').toLowerCase()] || 'bottom'));
  if (f.indent) css.push('padding-left:' + (3 + f.indent * 7) + 'px');
  if (/^wrap$/i.test(f.wrap || '')) css.push('white-space:pre-wrap', 'overflow-wrap:anywhere');
  else if (spill && !/^(cut|block)$/i.test(f.wrap || '')) css.push('overflow:visible');
  if (f.rot === 90 || f.rot === 270) css.push('writing-mode:vertical-rl' + (f.rot === 90 ? ';transform:rotate(180deg)' : ''));
  return css.join(';');
}
// Cells «by selected columns»: a text and the empty ones after it read as one.
function joinedCells(row, own, c, last) {
  const joined = (x) => !!((row.cells.get(x) || {}).f || {}).joined, empty = (x) => { const v = own.get(x); return !v || v.kind !== 'param' && v.text === ''; };
  if (!joined(c) || empty(c)) return 1;
  let to = c + 1;
  while (to <= last && joined(to) && empty(to) && !row.cells.get(to).cs) to++;
  return to - c;
}
const font2 = (f) => Math.round(((f.font && f.font.size) || 8) * 96 / 72 * 1.25);
// A picture of a cell: its own bytes, or a sign with the name of one the program has no artwork of.
function pictureHtml(p, size) {
  const high = p.mode === 'ByFontSize' ? size : 16, mime = !p.data ? '' : /^\/9j/.test(p.data) ? 'image/jpeg' : /^R0lG/.test(p.data) ? 'image/gif' : /^Qk/.test(p.data) ? 'image/bmp' : /^(PHN2|PD94)/.test(p.data) ? 'image/svg+xml' : 'image/png';
  if (p.data) return `<img class="pic" alt="" height="${high}" src="data:${mime};base64,${esc(p.data.replace(/[^A-Za-z0-9+/=]/g, ''))}">`;
  const name = String(p.ref || '').replace(/^v8ui:/, '');
  return `<svg class="pic" role="img" aria-label="Картинка ${esc(name)}" width="${high}" height="${high}" viewBox="0 0 16 16"><title>${esc(name)}</title><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="none" stroke="#6b7280"/><circle cx="5.5" cy="6.5" r="1.3" fill="#6b7280"/><path d="M2.5 12l3.5-3 2.5 2 2.5-3 2.5 3" fill="none" stroke="#6b7280"/></svg>`;
}
function sheetHtml(doc) {
  const h = hKnown(doc, 'h'), w = hKnown(doc, 'w') || 0;
  if (h === undefined) return '<p class="note">Содержимое документа не вычислено.</p>';
  const lost = hRaw(doc, 'lost'), notes = typeof lost === 'string' ? ['Не поддерживается ' + lost + '. Показано то, что было в документе до него.'] : lost ? ['Документ изменён способом, который программа не прослеживает: показано то, что было до этого.'] : [];
  notes.push(...(hRaw(doc, 'notes') || []));
  if (!h) return notesHtml(notes) + '<p class="empty">Пустой документ</p>';
  if (h > MAX_ROWS) notes.push(`Показаны первые ${COUNT(MAX_ROWS)} строк из ${COUNT(h)}.`);
  const count = Math.min(h, MAX_ROWS), texts = new Map();
  for (const [k, x] of doc.state) if (k.startsWith('c:')) { const [, r, c] = k.split(':').map(Number); if (r <= count) { if (!texts.has(r)) texts.set(r, new Map()); texts.get(r).set(c, x.k === 'raw' ? x.v : { text: null }); } }
  const rows = [], marks = new Set([0]);
  for (let r = 1; r <= count; r++) {
    const row = lookRow(doc, r), own = texts.get(r) || new Map();
    const last = Math.max(w, row.cols.length - 1, ...own.keys(), ...[...row.cells].map(([c, x]) => c + (x.cs || 1) - 1));
    const at = [0];
    for (let c = 1; c <= last; c++) { at[c] = Math.round((at[c - 1] + (row.cols[c] ?? 63)) * 100) / 100; marks.add(at[c]); }
    rows.push({ row, own, last, at });
  }
  // Rows may have columns of their own: the cells span the marks of all of them.
  const edges = [...marks].sort((a, b) => a - b), place = new Map(edges.map((x, i) => [x, i]));
  const covered = new Map();
  let out = `<table class="sheet" style="width:${edges[edges.length - 1]}px"><colgroup>` + edges.slice(1).map((x, i) => `<col style="width:${Math.round((x - edges[i]) * 100) / 100}px">`).join('') + '</colgroup><tbody>';
  rows.forEach(({ row, own, last, at }, i) => {
    out += `<tr style="height:${row.h ?? 15}px${row.h === 0 ? ';display:none' : ''}">`;
    let mark = 0, before = false;
    const hidden = covered.get(i) || [];
    for (let c = 1; c <= last;) {
      const look = row.cells.get(c) || {}, cell = own.get(c), chart = cell && cell.chart, cs = Math.max(1, Math.min(look.cs || (chart && chart.cols) || joinedCells(row, own, c, last), last - c + 1)), rs = Math.max(1, Math.min(look.rs || (chart && chart.rows) || 1, count - i));
      const to = c + cs - 1, from = place.get(at[c - 1]), end = place.get(at[to]);
      const under = hidden.find(([a, b]) => from >= a && from < b);
      if (under) { mark = Math.max(mark, under[1]); c++; continue; }
      if (end > from) {
        if (from > mark) out += `<td colspan="${from - mark}"></td>`;
        for (let k = 1; k < rs; k++) { if (!covered.has(i + k)) covered.set(i + k, []); covered.get(i + k).push([from, end]); }
        const text = !cell ? '' : cell.kind === 'param' ? '<' + cell.name + '>' : cell.text;
        const f = { ...row.all, ...look.f, ...(cs > 1 && !look.cs ? { r: ((row.cells.get(to) || look).f || {}).r } : {}) }, next = own.get(to + 1);
        const shown = chart ? chartSvg(chart, Math.round(edges[end] - edges[from]), rs * 15 - 4, { color: colorOf }) : text == null ? '<span class="unknown" title="Не вычислено">?</span>' : cell && cell.kind === 'param' ? `<span class="param">${esc(text)}</span>` : esc(text);
        const pic = f.pic && !chart ? pictureHtml(f.pic, font2(f)) : '';
        const full = (x) => !!x && (x.kind === 'param' || x.text !== ''), ha = String(f.ha || '').toLowerCase();
        const spill = !(ha !== 'right' && full(next)) && !((ha === 'right' || ha === 'center') && before), side = { center: 'center', right: 'flex-end' }[ha];
        const limit = row.h && /^wrap$/i.test(f.wrap || '') && rs === 1 ? row.h : row.max;
        out += `<td${end - from > 1 ? ` colspan="${end - from}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''} style="${esc(cellStyle(f, cell, spill))}">` + pic + (limit && shown ? `<div style="max-height:${Math.round(limit)}px;overflow:hidden">${shown}</div>` : shown && side && spill && !/^(wrap|cut|block)$/i.test(f.wrap || '') ? `<div style="display:flex;justify-content:${side}"><span>${shown}</span></div>` : shown) + '</td>';
        mark = end;
        before = full(cell);
      }
      c = to + 1;
    }
    out += '</tr>';
  });
  return notesHtml(notes) + `<div class="paper">${out}</tbody></table></div>`;
}
const notesHtml = (list) => list.map((t) => `<p class="note">${esc(t)}</p>`).join('');

// ---------- values ----------
const KIND_DIRS = { 'Справочник': 'Catalogs', 'Документ': 'Documents', 'ПланВидовХарактеристик': 'ChartsOfCharacteristicTypes', 'ПланСчетов': 'ChartsOfAccounts', 'ПланВидовРасчета': 'ChartsOfCalculationTypes', 'ПланОбмена': 'ExchangePlans', 'БизнесПроцесс': 'BusinessProcesses', 'Задача': 'Tasks', 'Обработка': 'DataProcessors', 'Отчет': 'Reports' };
class Viewer {
  constructor(a) { this.a = a; this.left = MAX_NODES; this.path = []; }

  text(v) {
    const t = this.a.stringOf(v);
    return t != null ? t : v.k === 'mdenum' || v.k === 'enum' ? v.text : null;
  }
  typeOf(v) {
    if (v.k === 'array') return v.valueTable ? 'ТаблицаЗначений' : v.valueList ? 'СписокЗначений' : v.fixed ? 'ФиксированныйМассив' : 'Массив';
    if (v.k === 'struct') return v.dcsType || (v.isMap ? 'Соответствие' : v.owner && v.owner.valueTable ? 'СтрокаТаблицыЗначений' : v.owner && v.owner.treeRows ? 'СтрокаДереваЗначений' : 'Структура');
    return { str: 'Строка', num: 'Число', bool: 'Булево', date: 'Дата', undef: 'Неопределено', null: 'Null', type: 'Тип', typedesc: 'ОписаниеТипов' }[v.k] || v.type || '';
  }
  // A value in a cell or beside a property's name.
  cell(value) {
    const v = this.a.force(value);
    if (!v) return '<span class="unknown">?</span>';
    if (--this.left < 0) return '<span class="unknown" title="Показана только часть результата">…</span>';
    switch (v.k) {
      case 'unknown': case 'lazy': case 'data': return `<span class="unknown" title="Не вычислено">? ${esc(v.path || v.text || '')}</span>`;
      case 'undef': case 'null': return `<span class="empty">${v.k === 'null' ? 'Null' : 'Неопределено'}</span>`;
      case 'num': return `<span class="num">${esc(this.text(v))}</span>`;
      case 'bool': return v.v ? 'Да' : 'Нет';
      case 'str': return v.v === '' ? '' : `<span class="str">${esc(v.v.length > MAX_TEXT ? v.v.slice(0, MAX_TEXT) + '…' : v.v)}</span>`;
      default:
    }
    const body = this.body(v);
    if (body === null) return esc(this.text(v) ?? v.shown ?? v.text ?? this.typeOf(v));
    // What the result itself holds is open while it is short.
    const open = this.path.length === 1 && body.length < 20000 ? ' open' : '';
    return `<details${open}><summary>${esc(this.title(v))}</summary>${body}</details>`;
  }
  title(v) {
    const n = v.k === 'array' ? v.items.length : v.k === 'struct' ? v.map.size : v.isTree ? v.treeTop.items.length : v.k === 'rec' && !v.props.size && v.items.length ? v.items.length : null;
    return this.typeOf(v) + (n == null ? '' : ' (' + COUNT(n) + ')');
  }
  // What a value holds; null — nothing beyond its text.
  body(v) {
    if (this.path.includes(v)) return '<p class="note">Тот же объект, что выше.</p>';
    if (this.path.length >= MAX_DEPTH) return '<p class="note">Глубже не показано.</p>';
    this.path.push(v);
    try { return this.content(v); } finally { this.path.pop(); }
  }
  content(v) {
    if (v.k === 'promise') return this.pairs([['Значение', v.value]]);
    if (v.k === 'array') return this.list(v);
    if (v.k === 'struct') {
      if (v.isMap) return this.table(['Ключ', 'Значение'], [...v.map.values()].map((f) => [f.key, f.value]));
      const note = v.open ? notesHtml(['Могут быть и другие поля: программа их не знает.']) : '';
      return note + (v.map.size ? this.pairs([...v.map.values()].map((f) => [f.name, f.value])) : '<p class="empty">Полей нет</p>');
    }
    if (v.k !== 'rec') return null;
    if (tabIs(v)) return sheetHtml(v);
    if (v.isTree) return this.tree(v);
    if (Array.isArray(v.result)) {
      const names = v.resultColumns || (v.result.length ? [...v.result[0].keys()] : []);
      return this.table(names, v.result.map((row) => names.map((n) => row.get(n.toLowerCase()))));
    }
    if (typeof v.docText === 'string' || v.templateText != null) return `<pre>${esc(typeof v.docText === 'string' ? v.docText : v.templateText)}</pre>`;
    if (v.bytes) return this.pairs([['Размер, байт', { k: 'num', v: v.bytes.length }]]);
    if (v.host) return this.host(v);
    const dotted = /^([\p{L}]+?)(Объект|Ссылка|НаборЗаписей|МенеджерЗаписи)\.([\p{L}\d_]+)(?:\.([\p{L}\d_]+))?$/u.exec(v.type || '');
    if (dotted && dotted[2] !== 'Ссылка') return this.object(v, dotted);
    if (!v.props.size && !v.items.length) return null;
    const own = new Map();
    for (const [l, x] of v.props) if (!/^[a-z]/i.test(l) || ![...v.props].some(([k, y]) => k !== l && y === x && !/^[a-z]/i.test(k))) own.set(l, x);
    return (own.size ? this.pairs([...own].map(([l, x]) => [(v.names && v.names.get(l)) || l, x])) : '') + (v.items.length ? this.table(['Значение'], v.items.map((x) => [x])) : '');
  }
  // An object with a state: its elements, its properties or the text it makes.
  host(v) {
    const h = this.a.hostSide(), parts = [];
    const fields = v.host.fields && v.host.fields(h, v);
    if (fields && fields.length) parts.push(this.pairs(fields.map(([n, x]) => [n, x || { k: 'unknown', text: n }])));
    const items = v.host.items && v.host.items(h, v);
    if (items && items.length) parts.push(this.table(['Значение'], items.map((x) => [x])));
    const d = v.host.describe && v.host.describe(h, v);
    if (d && d.gantt) parts.unshift(`<div class="scroll">${ganttSvg(d.gantt, { color: colorOf })}</div>`);
    if (d && d.formatted != null) parts.splice(0, parts.length, `<div class="paper">${d.formatted}</div>`);
    if (d && d.text) parts.push(`<details${parts.length ? '' : ' open'}><summary>Текст</summary><pre>${esc(d.text.slice(0, 200000))}</pre></details>`);
    return parts.length ? parts.join('') : null;
  }
  // An object of the database: the attributes the code gave, its tabular sections, then what it gave nothing.
  object(v, [, kind, what, name, part]) {
    let meta = null;
    try { meta = KIND_DIRS[kind] && this.a.index.objectMeta ? this.a.index.objectMeta(KIND_DIRS[kind], name) : null; } catch { /* not in the dump */ }
    const sections = new Map((meta ? meta.tabular : []).map((t) => [t.name.toLowerCase(), t]));
    if (part || what === 'НаборЗаписей') return this.records(v, part && sections.get(part.toLowerCase()));
    const attrs = new Map((meta ? meta.attributes : []).map((x) => [x.name.toLowerCase(), x]));
    const nameOf = (l) => (attrs.get(l) || sections.get(l) || {}).name || (v.names && v.names.get(l)) || l;
    const order = [...attrs.keys()], empty = (l) => { const x = v.props.get(l); return !x || (x.k === 'array' && x.part && !x.items.length); }, given = [...v.props].filter(([l]) => !sections.has(l) && !(v.props.get(l) || {}).items?.length);
    given.sort((x, y) => (order.indexOf(x[0]) + 1 || 1e6) - (order.indexOf(y[0]) + 1 || 1e6));
    let out = given.length ? this.pairs(given.map(([l, x]) => [nameOf(l), x])) : '<p class="empty">Реквизиты кодом не заданы</p>';
    for (const [l, x] of v.props) {
      if (given.some(([k]) => k === l) || empty(l)) continue;
      const rows = this.a.force(x);
      out += `<h3>${esc(nameOf(l))}</h3>` + (rows && rows.k === 'rec' ? this.records(rows, sections.get(l)) : rows && rows.k === 'array' ? this.list(rows) : this.cell(x));
    }
    const rest = [...attrs.values(), ...sections.values()].filter((x) => empty(x.name.toLowerCase())).map((x) => x.name);
    return out + (rest.length ? `<details class="rest"><summary>Код не задавал (${rest.length})</summary><p>${esc(rest.join(', '))}</p></details>` : '');
  }
  records(v, meta) {
    const order = meta ? meta.attributes.map((x) => x.name) : [], names = new Map();
    const rows = v.items.map((x) => this.a.force(x)).filter(Boolean);
    for (const n of order) if (rows.some((r) => r.props && r.props.has(n.toLowerCase()))) names.set(n.toLowerCase(), n);
    for (const r of rows) for (const l of (r.props || new Map()).keys()) if (!names.has(l)) names.set(l, (r.names && r.names.get(l)) || l);
    if (!rows.length) return '<p class="empty">Строк нет</p>';
    return this.table([...names.values()], rows.map((r) => [...names.keys()].map((l) => (r.props && r.props.has(l) ? r.props.get(l) : { skip: true }))), v.itemConds);
  }
  pairs(list) {
    return '<table class="props"><tbody>' + list.slice(0, MAX_ROWS).map(([n, x]) => `<tr><th scope="row">${esc(n)}</th><td>${this.cell(x)}</td></tr>`).join('') + '</tbody></table>' + this.cut(list.length);
  }
  cut(n) { return n > MAX_ROWS ? `<p class="note">Показаны первые ${COUNT(MAX_ROWS)} из ${COUNT(n)}.</p>` : ''; }
  table(names, rows, conds, titles = names) {
    if (!rows.length) return `<p class="empty">Строк нет${names.length ? '. Колонки: ' + esc(names.join(', ')) : ''}</p>`;
    let out = '<div class="scroll"><table class="grid"><thead><tr><th class="n">№</th>' + names.map((n, i) => `<th scope="col"${titles[i] && titles[i] !== n ? ` title="${esc(titles[i])}"` : ''}>${esc(n)}</th>`).join('') + '</tr></thead><tbody>';
    rows.slice(0, MAX_ROWS).forEach((row, i) => {
      const cond = conds && conds[i] && conds[i].length ? conds[i] : null;
      out += `<tr${cond ? ` class="maybe" title="${esc('Строка есть при условии: ' + cond.join('; '))}"` : ''}><td class="n">${i + 1}</td>` + row.map((x) => (x && x.skip ? '<td></td>' : `<td>${this.cell(x || { k: 'undef' })}</td>`)).join('') + '</tr>';
    });
    return out + '</tbody></table></div>' + this.cut(rows.length);
  }
  columnsOf(holder) {
    const keys = [...holder.columns.keys()].filter((c) => c !== '*');
    return { keys, names: keys.map((c) => (holder.columnNames && holder.columnNames.get(c)) || c), titles: keys.map((c) => (holder.columnTitles && holder.columnTitles.get(c)) || '') };
  }
  cellsOf(row, keys) { return keys.map((c) => { const f = row.map && row.map.get(c); return f ? f.value : row.map ? this.a.getMember(row, c, c, { line: 0 }) : { skip: true }; }); }
  list(v) {
    if (v.columns) { const { keys, names, titles } = this.columnsOf(v); return this.table(names, v.items.map((r) => this.cellsOf(this.a.force(r), keys)), v.conds, titles); }
    const items = v.items.map((x) => this.a.force(x));
    if (v.valueList) return this.table(['Значение', 'Представление', 'Пометка'], items.map((x) => ['значение', 'представление', 'пометка'].map((n) => (x.map.get(n) || { value: { skip: true } }).value)), v.conds);
    // An array of alike structures reads as a table.
    const alike = items.length > 1 && items.every((x) => x && x.k === 'struct' && !x.isMap && x.map.size && x.map.size === items[0].map.size && [...x.map.keys()].every((k) => items[0].map.has(k)));
    if (alike) { const keys = [...items[0].map.keys()]; return this.table(keys.map((k) => items[0].map.get(k).name), items.map((x) => keys.map((k) => x.map.get(k).value)), v.conds); }
    return this.table(['Значение'], items.map((x) => [x]), v.conds);
  }
  tree(v) {
    const { keys, names, titles } = this.columnsOf(v.holder);
    const rows = [];
    const walk = (list, level) => { for (const r of list.items) { if (rows.length > MAX_ROWS) return; const below = r.treeChildren && r.treeChildren.items.length; rows.push([r, level, below]); if (below) walk(r.treeChildren, level + 1); } };
    walk(v.treeTop, 0);
    if (!rows.length) return `<p class="empty">Строк нет${names.length ? '. Колонки: ' + esc(names.join(', ')) : ''}</p>`;
    let out = '<div class="scroll"><table class="grid tree"><thead><tr>' + names.map((n, i) => `<th scope="col"${titles[i] && titles[i] !== n ? ` title="${esc(titles[i])}"` : ''}>${esc(n)}</th>`).join('') + '</tr></thead><tbody>';
    for (const [r, level, below] of rows.slice(0, MAX_ROWS)) {
      out += `<tr data-level="${level}">` + this.cellsOf(r, keys).map((x, i) => `<td${i ? '' : ` style="padding-left:${8 + level * 18}px"`}>${i ? '' : below ? '<button type="button" aria-expanded="true" aria-label="Свернуть или развернуть"></button>' : '<i></i>'}${this.cell(x)}</td>`).join('') + '</tr>';
    }
    return out + '</tbody></table></div>' + this.cut(rows.length);
  }
}
/** The value of a run (its analyzer and the value) as HTML: { type, html }. */
export function valueHtml(a, value) {
  const v = a.force(value), viewer = new Viewer(a);
  if (!v) return { type: '', html: '<p class="empty">Значения нет</p>' };
  const known = !['unknown', 'lazy', 'data'].includes(v.k), body = known ? viewer.body(v) : null;
  return { type: known ? viewer.title(v) : '', html: body ?? `<div class="plain">${viewer.cell(v)}</div>` };
}

const STYLE = `:root{color-scheme:light dark;--bg:#fff;--fg:#1c1f23;--dim:#5b636d;--line:#d5dae0;--head:#f3f5f7;--warn:#7a4b00;--bad:#a4161a;--link:#0b57a4}
@media (prefers-color-scheme:dark){:root{--bg:#1b1d20;--fg:#e4e7ea;--dim:#a3abb5;--line:#3b4148;--head:#25292e;--warn:#f0b95b;--bad:#ff9a94;--link:#8cc2ff}}
*{box-sizing:border-box}body{margin:0;padding:20px 24px;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,'Segoe UI',sans-serif}
h1{font-size:18px;margin:0 0 2px}h2{font-size:15px;margin:22px 0 8px}h3{font-size:14px;margin:16px 0 6px}
.dim,.empty{color:var(--dim)}.note{color:var(--warn);margin:6px 0}.bad{color:var(--bad)}.unknown{color:var(--warn)}ul{margin:4px 0;padding-left:20px}
table{border-collapse:collapse}.scroll{overflow:auto;max-height:80vh;width:fit-content;max-width:100%;border:1px solid var(--line)}
.grid th,.grid td,.props th,.props td{border:1px solid var(--line);padding:4px 8px;text-align:left;vertical-align:top}
.scroll>.grid{border-style:hidden}.grid thead th{position:sticky;top:0;background:var(--head);font-weight:600;z-index:1}.props>tbody>tr>th{background:var(--head);font-weight:500;white-space:nowrap}
.n{color:var(--dim);text-align:right!important;font-weight:400}.num{display:block;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.props>tbody>tr>td>.num,.plain .num{display:inline}.str{white-space:pre-wrap;overflow-wrap:anywhere}
.maybe{opacity:.7;font-style:italic}details>summary{cursor:pointer;color:var(--link)}details[open]>summary{margin-bottom:6px}pre{margin:0;padding:10px;background:var(--head);overflow:auto;max-height:80vh;white-space:pre-wrap}
.tree button,.tree i{display:inline-block;width:18px;padding:0;border:0;background:none;color:var(--dim);font:inherit;text-align:left}.tree button{cursor:pointer}.tree button::before{content:'▾'}.tree button[aria-expanded=false]::before{content:'▸'}.tree td:first-child .num{display:inline}
.tree tr[hidden]{display:none}.plain{font-size:16px}
.paper{overflow:auto;max-width:100%;width:fit-content;padding:16px;background:#fff;color:#000;border:1px solid var(--line);color-scheme:light}
.sheet{table-layout:fixed;font:8pt/1.2 Arial,sans-serif}.sheet td{padding:0 3px;overflow:hidden;white-space:pre}.sheet .pic{vertical-align:middle;margin-right:2px}.sheet .param{color:#6b5300}.sheet .unknown{color:#a4161a}${CHART_CSS}`;
const SCRIPT = `document.addEventListener('click',e=>{const b=e.target.closest('.tree button');if(!b)return;const open=b.getAttribute('aria-expanded')!=='true';b.setAttribute('aria-expanded',open);const row=b.closest('tr'),level=+row.dataset.level;let shut=null;for(let r=row.nextElementSibling;r&&+r.dataset.level>level;r=r.nextElementSibling){const l=+r.dataset.level;if(shut!==null&&l<=shut)shut=null;r.hidden=!open||shut!==null;const own=r.querySelector('button');if(shut===null&&own&&own.getAttribute('aria-expanded')!=='true')shut=l}})`;
const STATUS = { done: 'Вычислено полностью', 'needs-answers': 'Нужны ответы: результат не окончательный', raised: 'Исключение', failed: 'Не выполнено', 'not-reached': 'Строка не достигнута' };

/** The page of a run: r — its result with view. */
export function runPage(r, name = '') {
  const title = [name || r.method, r.target === 'result' ? '' : r.variable || r.expression].filter(Boolean).join(': ');
  const list = (head, items) => (items.length ? `<h2>${head}</h2><ul>${items.join('')}</ul>` : '');
  const messages = (r.effects || []).filter((e) => e.kind === 'message'), actions = (r.effects || []).filter((e) => e.kind !== 'message');
  const item = (e) => `<li>${esc(e.text)}${e.conditional ? ' <span class="dim">(по условию)</span>' : ''}</li>`;
  const value = r.view && (r.kind === 'function' || r.target !== 'result') ? r.view : null;
  return `<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${STYLE}</style></head>
<body><h1>${esc(title)}</h1><div class="${r.status === 'done' ? 'dim' : r.status === 'needs-answers' ? 'note' : 'bad'}">${esc(r.status === 'needs-answers' && !(r.questions || []).length && (r.not_supported || []).length ? 'Вычислено не полностью' : STATUS[r.status] || r.status)}${r.error ? ': ' + esc(r.error) : ''}</div>
${value ? `<main><h2>${esc(value.type || 'Значение')}</h2>${value.html}</main>` : ''}${list('Не поддерживается', (r.not_supported || []).map((t) => `<li>${esc(t)}</li>`))}${list('Нужны ответы', (r.questions || []).map((q) => `<li>${esc(q.question)}</li>`))}${list('Сообщения', messages.map(item))}${list('Действия, которые выполнила бы 1С', actions.map(item))}
<script>${SCRIPT}</script></body></html>
`;
}
