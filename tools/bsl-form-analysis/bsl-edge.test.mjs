// Collections at their edges, wrong arguments and properties, time zones and the order of a Соответствие as 1C 8.5.4
// gives them (bsl-edge.1c.json: a snippet that sets Р or an expression -> the text of Р, recorded 2026-12-31).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BUILDER_BASE } from './bsl-query-builder-base.mjs';
import { openCode, run } from '../bslrun/api.mjs';

// The answers were recorded in 1C in this time zone.
process.env.TZ = 'Asia/Yekaterinburg';

const plain = (s) => String(s).replace(/\r\n?/g, '\n').replace(/[\u00a0\u202f]/g, ' ').trim();

// bsl-steps.1c.json — DOM, ЧтениеXML, ЗаписьXML, ЧтениеJSON, ЗаписьJSON, ЧтениеДанных, text макеты by steps (recorded 2027-01-01).
// bsl-globals.1c.json — the global functions with arguments of every kind, presentations of rights, events, applications (8.5.4, 2027-01-01).
// bsl-dom.1c.json — XPath, walks over DOM, ДокументHTML, XSLT, canonical XML, an internet mail message, БлокировкаДанных, СравнениеЗначений,
// file streams, formatted strings, names of areas, selections by values (8.5.4, 2027-01-01).
// bsl-formatted-doc.1c.json, bsl-gantt.1c.json, bsl-query-builder.1c.json — ФорматированныйДокумент and Шрифт, ДиаграммаГанта, ПостроительОтчета and
// ПостроительЗапроса; withBase of the last — over the objects of bsl-query-builder-base.mjs (8.5.4, 2027-01-02).
const FILES = [['bsl-edge', 200], ['bsl-steps', 200], ['bsl-globals', 200], ['bsl-dom', 200], ['bsl-formatted-doc', 140], ['bsl-gantt', 50], ['bsl-query-builder', 85], ['bsl-query-builder', 150, 'withBase']];
let base = '';
after(() => { if (base) fs.rmSync(base, { recursive: true, force: true }); });
function builderBase() {
  if (!base) {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'builder-base-'));
    for (const [name, text] of Object.entries(BUILDER_BASE)) { const file = path.join(base, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '\ufeff' + text); }
  }
  return base;
}
for (const [file, least, part = 'cases'] of FILES) test('edges, refusals, orders and steps are those of 1C (' + file + '.1c.json' + (part === 'cases' ? '' : ', ' + part) + ')', () => {
  const { serializer, [part]: cases } = JSON.parse(fs.readFileSync(new URL('./' + file + '.1c.json', import.meta.url), 'utf8'));
  const lines = Object.keys(cases);
  const code = openCode(serializer.join('\n') + '\n' + lines.map((l, i) => `Функция Сл${i}()\nПопытка\n${/;\s*$/.test(l) ? l : 'Р = ' + l + ';'}\nВозврат Предст_(Р);\nИсключение\n`
    + 'Возврат "ОШИБКА " + КраткоеПредставлениеОшибки(ИнформацияОбОшибке());\nКонецПопытки;\nКонецФункции\n').join(''), { base: part === 'cases' ? '' : builderBase() });
  const wrong = [];
  lines.forEach((l, i) => {
    const r = run(code, { method: 'Сл' + i, generate: false, textLimit: 1e5 });
    const got = r.status === 'done' ? plain(r.value.text ?? r.value.display) : r.status + ' ' + (r.error || (r.questions || []).map((q) => q.question).join('; '));
    if (got !== cases[l]) wrong.push(l + '\n  1C:  ' + cases[l] + '\n  run: ' + got);
  });
  assert.deepEqual(wrong, []);
  assert.ok(lines.length > least);
});
