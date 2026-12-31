// Charts of reports: their data and scales against those 1C 8.5.4 put into its documents (bsl-chart.1c.json), and the pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openCode, run } from '../bslrun/api.mjs';
import { CHART_KINDS, chartScale, chartShade, chartSvg } from './bsl-chart.mjs';

const R = JSON.parse(fs.readFileSync(new URL('./bsl-chart.1c.json', import.meta.url), 'utf8'));
const whole = (code) => { for (let i = 0; i < 5; i++) code = code.replace(/‹(\w+)›/g, (_, n) => R.parts[n]); return code; };
const plain = (t) => String(t).replace(/\u00a0/g, ' ');
const wrap = (code) => openCode('Функция Т() Экспорт\nПерем Док; Результат = "";\n' + whole(code) + '\nВозврат Новый Структура("р,д", Результат, Док);\nКонецФункции');
function put(code) {
  let made = null;
  const r = run(wrap(code), { method: 'Т', view: (a, v) => { made = v; return ''; } }), at = (k) => made && made.map && made.map.get(k).value;
  const charts = [];
  if (at('д')) for (const [key, c] of at('д').state) if (key.startsWith('c:') && c.v && c.v.chart) charts.push({ row: Number(key.split(':')[1]) - 1, ...c.v.chart });
  return { r, size: at('р') && at('р').v && at('р').v.split('\n')[0], charts: charts.sort((a, b) => a.row - b.row) };
}
const numbers = (svg) => [...svg.matchAll(/(?:NaN|Infinity|undefined)/g)].length;

test('a chart of a report has the points, the series and the values 1C gives it, in the same place', () => {
  assert.ok(Object.keys(R.cases).length > 90);
  for (const [name, c] of Object.entries(R.cases)) {
    const { r, size, charts } = put(c.code);
    assert.equal(r.status, 'done', name + ': ' + JSON.stringify([r.error, r.not_supported, r.questions]));
    assert.equal(size, c.size, name);
    assert.equal(charts.length, c.charts.length, name);
    c.charts.forEach((want, i) => {
      const got = charts[i];
      for (const k of ['row', 'type', 'labels', 'legend', 'title', 'table', 'smooth', 'base', 'outline']) assert.deepEqual(got[k], want[k], name + ': ' + k);
      assert.deepEqual(got.points.map(plain), want.points, name);
      assert.deepEqual(got.series.map((s) => ({ t: plain(s.t), ...(s.line ? { line: true } : {}) })), want.series.map(({ t, line }) => ({ t, ...(line ? { line } : {}) })), name);
      assert.deepEqual(got.values.map((l) => l.map((v) => v && v.v)), want.values, name);
      assert.equal(numbers(chartSvg(got)), 0, name);
    });
  }
});

test('the marks of a scale are those of 1C', () => {
  for (const [min, max, marks] of R.scales) if (min || max) assert.deepEqual(chartScale(min, max).marks, marks, `${min}..${max}`);
});

test('every kind is drawn whatever the values are', () => {
  const series = ['А', 'Б <1>'].map((t) => ({ t })), made = (n, f) => series.map((_, s) => Array.from({ length: n }, (_, p) => f(s, p)));
  for (const type of Object.keys(CHART_KINDS)) for (const [n, f] of [[3, (s, p) => ({ v: s * 10 + p + 1 })], [3, () => null], [1, () => ({ v: 5 })], [2, (s, p) => ({ v: p ? -3 : 4 })], [0, () => null], [80, (s, p) => ({ v: p })]]) for (const legend of ['Right', 'Top', 'None']) {
    const svg = chartSvg({ type, series, points: Array.from({ length: n }, (_, p) => 'Точка ' + p), values: made(n, f), labels: 'SeriesValuePercent', legend, title: 'Сумма', table: legend === 'Top', smooth: true });
    assert.equal(numbers(svg), 0, type + ' ' + n);
    assert.ok(!svg.includes('<1>'), 'the words are escaped');
  }
});

test('the page of a run shows the chart, a kind that is not drawn is named', () => {
  const page = run(wrap(R.cases.two.code), { method: 'Т', html: true }).html;
  assert.match(page, /<svg class="ch"[^>]*aria-label="Сумма: Запад, Север, Юг"/);
  const { r } = put(R.cases.two.code.replace('‹run›', 'Дг.ПараметрыВывода.УстановитьЗначениеПараметра("ТипДиаграммы", ТипДиаграммы.Поверхность); ‹run›'));
  assert.equal(r.status, 'needs-answers');
  assert.deepEqual(r.not_supported, ['отчёт СКД: Вид диаграммы «Surface» не показывается']);
});

test('a colour used again is lighter or darker as in 1C', () => {
  for (const [first, ...rest] of [['#00FF00', '00CA00', '00E200', '00FA00', '00C500', '00DD00', '00F400', '00C000', '00D700', '00EF00', '00BA00', '00BA00'], ['#4080C0', '2E5D8B', '366DA3', '3E7CBB', '468CD2', '35699E'], ['#102030', '224365', '1A334D', '122435']]) rest.forEach((want, i) => {
    const got = chartShade(first, i + 1);
    for (const at of [0, 2, 4]) assert.ok(Math.abs(parseInt(got.slice(at + 1, at + 3), 16) - parseInt(want.slice(at, at + 2), 16)) <= 5, `${first} ${i + 1}: ${got} ${want}`);
  });
});

test('the settings of a chart: its palette, the titles of the scales, the levels, bubbles', () => {
  const of = (name) => put(R.cases[name].code).charts[0];
  assert.deepEqual(of('z_pal').series.map((s) => s.color), ['#00FF00', '#FF0000', '#99CCFF']);
  assert.equal(of('z_hp_c').under, 'Недели года');
  assert.equal(of('z_hh_c').title, '', 'the title of a scale is switched off');
  assert.deepEqual(of('z_rl_c').levels.map((q) => [q.v, q.t]), [[250, 'Уровень'], [70, 'Второй']]);
  assert.deepEqual(of('z_rfk').levels.map((q) => q.v), [36], 'a level of a resource is its total');
  assert.equal(of('z_ir_30').hole, 0.3);
  assert.equal(of('z_nl').bare, true);
  const bubble = put('‹data›‹scheme›‹totals›' + R.cases.res2.code.replace(/^‹data›‹scheme›‹totals›/, '').replace('‹run›', 'Дг.ПараметрыВывода.УстановитьЗначениеПараметра("ТипДиаграммы", ТипДиаграммы.Пузырьковая); ‹run›')).charts[0];
  assert.deepEqual([bubble.series.length, bubble.values[0].map((v) => v.v), bubble.sizes[0]], [1, [390.5, 991.75, 100.125], [6, 15, 15]]);
});
