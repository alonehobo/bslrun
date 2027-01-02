// The look of a report over given rows, against what 1C 8.5.4 put out over the same ones (bsl-dcs-sheet.1c.json; with templates
// of fields and groups — bsl-dcs-templates.1c.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import '../bslrun/api.mjs';
import { ConfigIndex } from './config-index.mjs';
import { FormAnalyzer } from './form-interpreter.mjs';
import { dcsReport, dcsSheet, dcsSheetOf } from './bsl-dcs-sheet.mjs';
import { dcSheetPlan, dcWhy, dcsOfXml } from './bsl-dcs.mjs';
import { sheetDigest } from './sheet-digest.mjs';

const RECORDED = JSON.parse(fs.readFileSync(new URL('./bsl-dcs-sheet.1c.json', import.meta.url), 'utf8'));
const MADE = JSON.parse(fs.readFileSync(new URL('./bsl-dcs-templates.1c.json', import.meta.url), 'utf8'));
// Templates of several cells, pictures, folders of fields and resources left in their places; the widths of that run are of other fonts and are not kept to.
const PLACES = JSON.parse(fs.readFileSync(new URL('./bsl-dcs-places.1c.json', import.meta.url), 'utf8'));
for (const set of [MADE, PLACES]) for (const c of Object.values(set.cases)) { c.schema = c.schema.replace(/‹(\d+)›/g, (_, n) => set.parts[n]); c.formats = set.formats; }
const window = {};
vm.runInNewContext(fs.readFileSync(new URL('../../packages/1c-preview-core/browser/dcs-standard-looks.js', import.meta.url), 'utf8'), { window });
const LOOKS = JSON.parse(JSON.stringify(window.DcsStandardLooks));
const h = new FormAnalyzer(new ConfigIndex({ extensions: [], read: () => null, commonModules: () => [] }), '', {}).hostSide();
const xmlOf = (body) => body.replace('@', () => RECORDED.namespaces);

const LONG = ['Раз два', 'Раз два три четыре', 'Раз два три четыре пять шесть семь', 'Раз два три четыре пять шесть семь восемь девять десять',
  'Раз два три четыре пять шесть семь восемь девять десять одиннадцать двенадцать тринадцать четырнадцать'];
// The five rows 1C had.
const rows = (name) => [['Альфа', 'Д1', 100], ['Альфа', 'Д1', 250.5], ['Альфа', 'Д2', 40], ['Бета', 'Д3', -15.25], ['Бета', 'Д3', 1000]].map(([a, b, sum], i) => {
  const n = i + 1, row = { 'Контрагент': h.str(a), 'Договор': h.str(b), 'Дата': { k: 'date', v: '2026010' + n + '000000' }, 'Сумма': h.num(sum), 'Кол': h.num(n), 'Ф': h.bool(n > 2), 'Р': h.num(n),
    'Т1': h.str('Общество с ограниченной ответственностью Ромашка и партнеры ' + n), 'Т2': h.str('ОченьДлинноеСловоБезПробеловКотороеНикудаНеПомещаетсяСовсем' + n), 'Т3': h.str('Строка один\nДва'), 'Т4': h.str(LONG.join(/^(d_|e_v)/.test(name) ? ' ' : '|')) };
  for (let k = 0; k < 10; k++) row['Р' + k] = h.num(n);
  return new Map(Object.entries(row));
});
const plain = (t) => String(t).split('\u00a0').join(' ').trimEnd();
const COLOUR = { 'ЦветФона': 'backColor', 'ЦветТекста': 'textColor', 'ЦветГраницы': 'borderColor' };

for (const [what, set] of [['the sheet', RECORDED], ['a sheet by templates', MADE], ['a sheet with wide templates, pictures, folders and resources in their places', PLACES]]) test(`${what} has the blocks, rows, merges, outline and looks 1C gives`, () => {
  for (const [name, c] of Object.entries(set.cases)) {
    const r = dcsSheet(h, { xml: xmlOf(c.schema), rows: rows(name), looks: LOOKS });
    assert.equal(r.error, undefined, name);
    const lines = r.blocks.flatMap((b) => b.rows), merges = [], outline = [...r.xml.matchAll(/<vg>([\s\S]*?)<\/vg>/g)].map((m) => m[1].replace(/<[^>]*>|\s/g, ''));
    assert.equal(lines.length, c.rows.length, name + ': rows');
    let at = 0;
    for (const b of r.blocks) {
      b.rows.forEach((row, i) => {
        for (const q of row.cells) if ((q.w || 1) > 1 || (q.h || 1) > 1) merges.push([at + i, q.at || 0, (q.h || 1) - 1, (q.w || 1) - 1].join(','));
      });
      at += b.rows.length;
    }
    assert.equal(merges.sort().join(' '), c.merges, name + ': merges');
    assert.equal(outline.sort().join(' '), c.outline, name + ': outline');
    assert.equal(String(r.fixed || ''), c.fixed, name + ': fixed rows');
    c.rows.forEach(([, height, ...cells], i) => {
      assert.equal(lines[i].h || 0, height, name + ': height of row ' + i);
      const own = new Map(lines[i].cells.map((q) => [q.at || 0, q]));
      for (const [col, text, format] of cells) {
        const q = own.get(col), where = name + ': r' + i + 'c' + col;
        if (!q) { assert.equal(text, '', where); continue; }
        assert.equal(plain(q.t), plain(text), where);
        const f = c.formats[format];
        for (const [key, tag] of Object.entries(COLOUR)) assert.equal((q.f[key] || '').replace(/^web:/, ''), (f[tag] || '').replace(/^(web|d\dp1):/, ''), where + ' ' + tag);
        const align = q.f['ГоризонтальноеПоложение'];
        assert.equal(align && align !== 'Auto' ? align : '', f.horizontalAlignment || '', where + ' alignment');
        assert.equal(!!(q.f['Картинка'] && q.f['Картинка'].picture), !!f.picIndex, where + ' picture');
        assert.equal(q.f['Формат'] || '', (f.format || '').trim(), where + ' format');
        assert.equal(Number(q.f['Отступ'] || 0), Number(f.indent || 0), where + ' indent');
      }
    });
  }
});

test('the columns are as wide as 1C makes them', () => {
  for (const [name, c] of [...Object.entries(RECORDED.cases), ...Object.entries(MADE.cases)]) {
    const r = dcsSheet(h, { xml: xmlOf(c.schema), rows: rows(name), looks: LOOKS });
    // A font of the style is not known here: its text is measured as Arial.
    const most = name === 'e_style_font' ? 3 : 1;
    let own;
    sheetDigest(r.xml).widths.forEach((set, at) => {
      own = set || own;
      if (c.widths[at]) for (const [i, w] of c.widths[at].split(' ').filter(Boolean).map((q) => q.split(':'))) if (w !== 'undefined') { const got = (own.find((q) => q[0] === Number(i)) || [])[1]; assert.ok(Math.abs(got - w) <= most, `${name}: column ${i} of row ${at} ${got}, 1C ${w}`); }
    });
  }
});

test('a run puts out by templates the same sheet as the page, or says what it does not follow', () => {
  h.sheetLooks = (name) => (name ? null : { ...LOOKS });
  const run = (xml, data) => dcWhy(() => { const s = dcsOfXml(h, xml).dc; return dcsSheetOf(h, dcSheetPlan(h, s, s.p.variants.items[0].p.settings), new Map(), data); });
  for (const [name, c] of Object.entries(MADE.cases)) {
    const own = run(xmlOf(c.schema), rows(name));
    assert.equal(own.why, undefined, name);
    assert.equal(own.value.xml, dcsSheet(h, { xml: xmlOf(c.schema), rows: rows(name), looks: LOOKS }).xml, name);
  }
  // A template of two cells for a field: the page and a run have both of them.
  const body = MADE.cases.mf_w.schema, cell = /<dcsat:tableCell>[\s\S]*?<\/dcsat:tableCell>/.exec(body)[0], two = xmlOf(body.replace(cell, cell + cell));
  const page = dcsSheet(h, { xml: two, rows: rows('t'), looks: LOOKS }), own = run(two, rows('t'));
  assert.deepEqual([own.why, page.notes, own.value.xml === page.xml], [undefined, [], true]);
  assert.ok(page.blocks.at(-1).rows.some((r) => r.cells.filter((q) => plain(q.t) === '390,5').length === 2));
});

test('the border of a side goes over the common one, on or off by itself', () => {
  const borders = (name) => { const xml = dcsSheet(h, { xml: xmlOf(MADE.cases[name].schema), rows: rows(name), looks: LOOKS }).xml; const lines = [...xml.matchAll(/<line width="(\d)"[^>]*>.*?>(\w+)<\/v8ui:style>/g)].map((m) => m[1] + m[2]); return [...new Set([...xml.matchAll(/<(border|(?:left|top|right|bottom)Border)>(\d+)</g)].map((m) => m[1] + ' ' + lines[m[2]]))].sort(); };
  assert.deepEqual(['r_b1', 'r_b3', 'r_b4', 'r_b6'].map(borders), [['border 1Dotted'], ['border 2Solid'], ['border 1Dotted'], ['bottomBorder 2Solid', 'leftBorder 2Solid', 'rightBorder 2Solid', 'topBorder 1Dotted']]);
});

test('made up rows meet the conditions of the appearance and are the same every time', () => {
  const xml = fs.readFileSync(new URL('../../tests/fixtures/dcs-report/Template.xml', import.meta.url), 'utf8');
  const r = dcsReport({ xml, looks: LOOKS }), cells = r.blocks.flatMap((b) => b.rows).flatMap((q) => q.cells);
  assert.ok(cells.some((c) => c.t === 'ООО «Ромашка»' && c.f['ЦветФона'] === '#E2EFDA'));
  assert.ok(cells.some((c) => c.field === 'Сумма' && c.num && c.f['ЦветТекста'] === '#C00000'));
  assert.equal(dcsReport({ xml, looks: LOOKS }).xml, r.xml);
  assert.deepEqual(r.notes, []);
  assert.deepEqual(r.blocks.at(-1).columns.map((c) => c.fields), [['Контрагент', 'Договор', 'Дата'], ['Сумма'], ['Кол']]);
});

test('attributes go into the cell of their field, apart or into one column of theirs', () => {
  const c = RECORDED.cases.a_one.schema, own = h.str('Альфа');
  const data = [new Map([['Контрагент', own], ['Контрагент.ИНН', h.str('77')], ['Контрагент.КПП', h.str('01')], ['Сумма', h.num(5)], ['Кол', h.num(1)]])];
  const pick = '<dcsset:item xsi:type="dcsset:SelectedItemField"><dcsset:field>Контрагент</dcsset:field></dcsset:item>';
  assert.ok(c.includes(pick));
  const more = ['ИНН', 'КПП'].map((n) => pick.replace('Контрагент<', 'Контрагент.' + n + '<')).join('');
  const head = (place) => {
    const out = place ? `<dcsset:outputParameters><dcscor:item xsi:type="dcsset:SettingsParameterValue"><dcscor:parameter>РасположениеРеквизитов</dcscor:parameter><dcscor:value xsi:type="dcsset:DataCompositionAttributesPlacement">${place}</dcscor:value></dcscor:item></dcsset:outputParameters>` : '';
    const xml = xmlOf(c.replace(pick, pick + more).replace('<dcsset:item xsi:type="dcsset:StructureItemGroup">', out + '$&'));
    return dcsSheet(h, { xml, rows: data, looks: LOOKS }).blocks.at(-1).rows.slice(0, 2).map((r) => r.cells.slice(0, 3).map((q) => q.t));
  };
  assert.deepEqual(head('')[1][0], 'Альфа, 77, 01');
  assert.deepEqual(head('Separately')[1], ['Альфа', '77', '01']);
  assert.deepEqual(head('SpecialPosition')[1].slice(0, 2), ['Альфа', '77, 01']);
});

const TABLE = fs.readFileSync(new URL('../../tests/fixtures/dcs-report/Template.xml', import.meta.url), 'utf8');
test('a table folds and fixes both its rows and its columns', () => {
  const r = dcsSheet(h, { xml: TABLE, variant: 'Т', rows: rows('t'), looks: LOOKS });
  const lists = (tag) => [...r.xml.matchAll(new RegExp('<' + tag + '><b>([0-9]+)</b>(?:<e>([0-9]+)</e>)?<g>([A-Za-z]+)</g>', 'g'))].map((m) => m[1] + '-' + (m[2] || m[1]) + m[3]);
  assert.deepEqual(lists('hg'), ['3-6Begin', '9-10Begin', '13-16Begin']);
  assert.deepEqual(lists('vg'), ['3-4Begin', '6-6Begin']);
  assert.deepEqual([r.fixed, r.fixedColumns], [2, 1]);
  assert.deepEqual(r.blocks[0].rows.at(-1).cells.filter((c) => c.t).map((c) => plain(c.t)), ['Итого', '350,50', '3', '100,00', '1', '250,50', '2', '40,00', '3', '40,00', '3', '984,75', '9', '-15,25', '4', '1 000,00', '5', '1 375,25', '15']);
});

test('a table inside a group: a record is a list of its fields and folds what is under it', () => {
  const r = dcsSheet(h, { xml: TABLE, variant: 'С', rows: rows('t'), looks: LOOKS }), all = r.blocks.flatMap((b) => b.rows), text = (i) => all[i].cells.map((c) => plain(c.t));
  // As in 1C: four lines and seven of the table, then the blank one, for each of the two records; the total at the end.
  assert.deepEqual([text(0), text(1), text(2), text(3)], [['Контрагент', 'Альфа'], ['Сумма', '390,50'], ['Количество', '6'], ['', '']]);
  assert.deepEqual([text(all.length - 3), text(all.length - 2), text(all.length - 1)], [['Итого'], ['Сумма', '1 375,25'], ['Количество', '15']]);
  const starts = all.flatMap((row, i) => (plain(row.cells[0].t) === 'Контрагент' ? [i] : []));
  assert.equal(starts.length, 2);
  assert.deepEqual(r.outline, [[4, starts[1] - 1, 'Begin'], [starts[1] + 4, all.length - 4, 'Begin']]);
  assert.match(r.xml, new RegExp(`<vg><b>4</b><e>${starts[1] - 1}</e><g>Begin</g></vg>`));
  assert.deepEqual([r.fixed, r.notes], [0, []]);
  const made = dcsSheet(h, { xml: TABLE, variant: 'С', looks: LOOKS }), lines = made.blocks.reduce((n, b) => n + b.rows.length, 0);
  assert.ok(lines > 15 && lines < 60, String(lines));
});

test('the made up rows of a table give a few columns, not hundreds', () => {
  const b = dcsSheet(h, { xml: TABLE, variant: 'Т', looks: LOOKS }).blocks[0];
  assert.ok(b.rows.length > 6 && b.widths.length > 6 && b.widths.length < 40, b.rows.length + ' x ' + b.widths.length);
});
