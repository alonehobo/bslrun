// Charts of reports drawn by the program itself: the data of a chart into an SVG picture, without the platform.
// The scale, the palette and the places of the parts follow the charts 1C 8.5.4 draws in a report.
//
// A chart: { type — ChartType, points: [text], series: [{ t, color, line, auto }], values: [series][point] → { v, t, color } | null,
//   labels — ChartLabelType, legend — Right | Left | Top | Bottom | None, title — of the axis of values, smooth, table, base, outline, background, format }.
import { shTextWidth } from './bsl-dcs-sheet.mjs';

/** The colours 1C gives to series one after another. */
export const CHART_PALETTE = ('4CC8FF FF8779 FFC000 5FC26E 9E99F2 ECCB66 C765FF 71D1C8 B1FF4C 66B4EC A766EC FF79E8 AB6D90 C3996B B1C0C9 B49EB4 9F6D4D FAAF40 B0B073 AC7A74 C1B49A 74CCE5 C28B9A 999889 6E9B74 8FA1C9 7B7C7F 809EAD '
  + '7C78BD B79E4F 9E50CA 549C95 8CCA3C 4F8CB7 824FB7 CA60B8 764B64 8E704E 838E94 7F707F 6A4933 C58A32 7B7B51 775550 8C8370 599DB0 8D6570 64645A 49664C 697794 AEB0B4 596E78 C26558 D8D13E').split(' ').map((c) => '#' + c);
// The other palettes by their names; those of points on a plane when the resources are several.
const CH_PALETTES = { Bright: '00CBFF FFD500 E70069 FF7300 B0FF00 FF0000 E300FF 81D22F 598FFF E30000', Pastel: 'F1EDA5 DAB9FF 87F6FF FFB9DE 83FFBD FFAEAE FFC49C FFFB96 CAFF7E 9BF9BD',
  Warm: 'F26223 FAA41B F17B6A FFF205 BFE556 FFD203 F78F5A FCB040 FAA294 FFF567 C8F08F FFDC5E BF4D17 C48212 BB2614 CDBE01 81B742 C8A606', Cold: '588BA4 4AB593 8081B8 67AADF 7BC1D8 00617A 36856B 6E5C96 145B9B 00A4BE 8BB9D6 9FCDB6 B2A7D0 60BAE3 A7D6EB', plane: '2EB5FF F56B6B FFBD2B 3DA64A 7D7DF5 F5921F' };
/** The colours of a palette 1C has by its name; null — not known here. */
export const chartPalette = (name) => (/^(Auto|Soft|Custom|)$/.test(name || '') ? CHART_PALETTE : CH_PALETTES[name] ? CH_PALETTES[name].split(' ').map((c) => '#' + c) : null);
/** The colour of a palette used for the n-th time in a chart: lighter or darker each time. */
export function chartShade(color, n) {
  const m = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color || '');
  if (!n || !m) return color;
  const c = m.slice(1).map((q) => parseInt(q, 16) / 255), top = Math.max(...c), sign = top < 0.49 ? -1 : 1, most = sign < 0 ? Math.min(top, 0.15) : Math.min(1 - top, 0.15);
  let d = -0.207;
  for (let i = 1; i < Math.min(n, 10); i++) { d += 0.0927; if (d > most + 1e-9) d -= 0.295; }
  const to = Math.min(1, Math.max(0, top + d * sign));
  return '#' + c.map((q) => Math.round((top ? (q / top) * to : to) * 255).toString(16).padStart(2, '0').toUpperCase()).join('');
}
/** The kinds that are drawn: the family, how the series are put together, with a depth or without. */
export const CHART_KINDS = (() => {
  const out = {};
  for (const [name, family] of [['Column', 'column'], ['Bar', 'bar']]) for (const [pre, sum] of [['', ''], ['Stacked', 'stacked'], ['Normalized', 'share']]) for (const deep of ['', '3D']) out[pre + name + deep] = { family, sum, deep: !!deep };
  for (const [name, family, sum] of [['Line', 'line', ''], ['StackedLine', 'line', 'stacked'], ['Step', 'step', ''], ['Area', 'area', ''], ['StackedArea', 'area', 'stacked'], ['NormalizedArea', 'area', 'share'],
    ['RadarLine', 'radar', ''], ['RadarStackedLine', 'radar', 'stacked'], ['RadarArea', 'radar-area', ''], ['RadarStackedArea', 'radar-area', 'stacked'], ['RadarNormalizedArea', 'radar-area', 'share'], ['Gauge', 'gauge', ''], ['Bubble', 'bubble', ''], ['Scatter', 'scatter', '']]) out[name] = { family, sum };
  for (const deep of ['', '3D']) { out['Pie' + deep] = { family: 'pie', deep: !!deep }; out['Donut' + deep] = { family: 'donut', deep: !!deep }; out['Funnel' + deep] = { family: 'funnel' }; out['NormalizedFunnel' + deep] = { family: 'funnel', sum: 'share' }; }
  return out;
})();
/** The kinds whose parts are series: points alone take their place. */
export const chartOfParts = (type) => /^(pie|donut|funnel|gauge)$/.test((CHART_KINDS[type] || {}).family);

const CH_LINE = 12.5, CH_PITCH = 14.7, CH_FONT = 11;
const chEsc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const chR = (x) => String(Math.round(x * 10) / 10);
const chWidth = (t) => shTextWidth(String(t), CH_FONT, false);
const chNumber = (v, digits = 10) => { const [a, b] = String(Number(Math.abs(v).toFixed(digits))).split('.'); return (v < 0 && Number(Math.abs(v).toFixed(digits)) ? '-' : '') + a.replace(/\B(?=(\d{3})+$)/g, '\u00a0') + (b ? ',' + b : ''); };
/** The marks of a scale from zero over the values: the step is 1, 2 or 5 of a power of ten; fine — that of round scales. */
export function chartScale(min, max, fine = false) {
  let lo = Math.min(0, min), hi = Math.max(0, max);
  if (hi === lo) hi = lo + 1;
  const range = hi - lo, power = Math.pow(10, Math.floor(Math.log10(range) + 1e-9)), r = range / power, unit = r < 1 + 1e-9 ? 1 : r;
  const step = power * (fine ? (unit <= 2 + 1e-9 ? 0.2 : unit <= 5 + 1e-9 ? 0.5 : 1) : unit <= 1 ? 0.2 : unit <= 2 + 1e-9 ? 0.5 : unit <= 5 + 1e-9 ? 1 : 2);
  const from = Math.floor(lo / step + 1e-9), to = Math.ceil(hi / step - 1e-9), marks = [];
  for (let i = from; i <= to; i++) marks.push(Number((i * step).toPrecision(12)));
  return { lo: marks[0], hi: marks[marks.length - 1], marks };
}
// A smooth line through the points that goes no higher and no lower than they do.
function chSmooth(p) {
  const n = p.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0] || 1));
  for (let i = 0; i < n; i++) m.push(i === 0 || i === n - 1 ? 0 : d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]));
  let out = `M${chR(p[0][0])} ${chR(p[0][1])}`;
  for (let i = 0; i < n - 1; i++) { const s = (p[i + 1][0] - p[i][0]) / 3; out += `C${chR(p[i][0] + s)} ${chR(p[i][1] + m[i] * s)} ${chR(p[i + 1][0] - s)} ${chR(p[i + 1][1] - m[i + 1] * s)} ${chR(p[i + 1][0])} ${chR(p[i + 1][1])}`; }
  return out;
}
const chPath = (p) => p.map(([x, y], i) => (i ? 'L' : 'M') + chR(x) + ' ' + chR(y)).join('');
const chMarker = (kind, x, y, fill, tip = '', r = 4) => { const own = `fill="${fill}"`, end = tip ? `>${tip}</` : null, tag = kind === 0 ? 'path' : kind === 1 ? 'rect' : 'circle';
  const shape = kind === 0 ? `<path d="M${chR(x - r)} ${chR(y)}L${chR(x)} ${chR(y - r)}L${chR(x + r)} ${chR(y)}L${chR(x)} ${chR(y + r)}Z" ${own}` : kind === 1 ? `<rect x="${chR(x - r)}" y="${chR(y - r)}" width="${2 * r}" height="${2 * r}" ${own}` : `<circle cx="${chR(x)}" cy="${chR(y)}" r="${r}" ${own}`;
  return shape + (end ? end + tag + '>' : '/>'); };

/** The colour of a report as a page knows it; '' — not known. */
export function chartColor(v) {
  if (/^#[\da-f]{6}$/i.test(v || '')) return v;
  const web = (/^(?:d\d+p\d+:|web:)([a-z]+)$/i.exec(v || '') || [])[1];
  return web ? web.toLowerCase() : '';
}

/** The picture of a chart, `w` by `h` points of the screen. color — a colour of the report as the page knows it. */
export function chartSvg(chart, w = 715, h = 446, { color = chartColor } = {}) {
  const { family, sum, deep } = CHART_KINDS[chart.type] || CHART_KINDS.Column;
  const series = chart.series.map((s, i) => ({ ...s, i, fill: color(s.color) || CHART_PALETTE[i % CHART_PALETTE.length] })), points = chart.points;
  const at = (s, p) => (chart.values[s] || [])[p] || null, num = (s, p) => { const c = at(s, p); return c && Number.isFinite(c.v) ? c.v : 0; };
  const fillOf = (s, p) => { const c = at(s.i, p); return (c && c.color && color(c.color)) || s.fill; };
  const out = [], put = (t) => out.push(t);
  const text = (x, y, t, anchor = 'start', more = '') => put(`<text x="${chR(x)}" y="${chR(y)}"${anchor === 'start' ? '' : ` text-anchor="${anchor}"`}${more}>${chEsc(t)}</text>`);
  const line = (x1, y1, x2, y2, cls) => put(`<path class="${cls}" d="M${chR(x1)} ${chR(y1)}L${chR(x2)} ${chR(y2)}"/>`);
  const total = (p) => series.reduce((a, s) => a + Math.abs(num(s.i, p)), 0), rate = (s, p) => { const all = total(p); return all ? num(s, p) / all : 0; };
  const said = (s, p) => { const c = at(s, p); return c && c.t !== undefined && c.t !== '' ? c.t : chNumber(c ? c.v : 0); };
  const percent = (s, p) => chNumber(rate(s, p) * 100, 2) + '%';
  const tipOf = (s, p) => `<title>${chEsc([points[p], series[s].t].filter(Boolean).join(', ') + ': ' + said(s, p))}</title>`;
  // The words at a value: the series, the point, the value, its share.
  const labels = String(chart.labels || 'None');
  const label = (s, p) => [/^Series/.test(labels) ? series[s].t : null, /Point/.test(labels) ? points[p] : null, /Value/.test(labels) ? said(s, p) : null, /Percent/.test(labels) && num(s, p) ? percent(s, p) : null].filter((t) => t !== null && t !== '').join(', ');

  // ---- the legend
  let left = 0, right = w, top = 0, bottom = h - 3;
  // With several series the first one of a plane is along it.
  const plane = /^(bubble|scatter)$/.test(family), along0 = plane && series.length > 1 ? series[0] : null;
  const where = chart.legend || 'Right', up = sum && /^(column|line|area)$/.test(family), named = up ? [...series].reverse() : along0 ? series.slice(1) : series;
  const lined = (s) => (/^(line|step|area|radar)$/.test(family) || s.line) && family !== 'radar-area', swatch = (s, x, y) => {
    if (plane) { const cy = y, cx = x + 6.3; if (family === 'bubble') put(`<circle cx="${chR(cx)}" cy="${chR(cy)}" r="6.3" fill="${s.fill}"/>`); else put(chMarker(s.i % 3, cx, cy, s.fill, '', 6.3)); return; }
    if (!lined(s)) { put(`<rect x="${chR(x)}" y="${chR(y - 6)}" width="12.5" height="12.5" fill="${s.fill}"${chart.outline ? ' class="ch-edge"' : ''}/>`); return; }
    const mid = x + 12.6;
    if (family === 'area') put(`<rect x="${chR(x)}" y="${chR(y)}" width="25" height="6" fill="${s.fill}" fill-opacity="${chAlpha(s.i, series.length)}"/>`);
    put(`<path d="M${chR(x)} ${chR(y)}H${chR(x + 25)}" stroke="${s.fill}" stroke-width="2"/>`);
    if (family !== 'area' && family !== 'step') put(chMarker(s.i % 3, mid, y, s.fill));
  };
  const wide = series.some(lined) ? 25.3 : 12.5;
  if (where !== 'None' && named.length) {
    const most = Math.max(0, ...series.map((s) => chWidth(s.t))), pitch = /^(column|bar|line|step|area|pie|donut)$/.test(family) ? CH_PITCH : 18.8, item = wide + 2 + most;
    if (where === 'Left' || where === 'Right') {
      // Those that do not fit go into more columns, line by line.
      const fit = Math.max(1, Math.floor(bottom / pitch)), across = Math.max(1, Math.min(Math.ceil(named.length / fit), Math.max(1, Math.floor((w * 0.6) / (item + 8))))), rows = Math.min(fit, Math.ceil(named.length / across)), width = across * item + (across - 1) * 8;
      const x0 = where === 'Left' ? 2 : w - 8.4 - width, y0 = (bottom - rows * pitch) / 2 + pitch / 2;
      named.slice(0, rows * across).forEach((s, i) => { const x = x0 + (i % across) * (item + 8), y = y0 + Math.floor(i / across) * pitch; swatch(s, x, y); text(x + wide + 2, y + 4, s.t); });
      if (where === 'Left') left = x0 + width + 8.4; else right = x0 - 2;
    } else {
      const step = item + 10.4, per = Math.max(1, Math.min(named.length, Math.floor(w / step))), rows = Math.min(Math.ceil(named.length / per), Math.floor(h / 3 / pitch)), x0 = (w - per * step) / 2 + 1;
      named.slice(0, rows * per).forEach((s, i) => { const x = x0 + (i % per) * step, y = (where === 'Top' ? 7 : bottom - rows * pitch + 7) + Math.floor(i / per) * pitch; swatch(s, x, y); text(x + wide + 2, y + 4, s.t); });
      if (where === 'Top') top = rows * pitch; else bottom -= rows * pitch;
    }
  }

  // ---- the values the scale is over
  const bars = series.filter((s) => !s.line);
  const valueOf = (s, p) => (sum === 'share' ? rate(s, p) * 100 : num(s, p));
  // The ends of a value put over those before it: what is below zero is put together apart.
  const stack = new Map();
  if (sum) points.forEach((_, p) => { let plus = 0, minus = 0; for (const s of series) { const v = valueOf(s.i, p), from = v < 0 ? minus : plus; stack.set(s.i + ':' + p, [from, from + v]); if (v < 0) minus += v; else plus += v; } });
  const base = sum ? 0 : Number(chart.base) || 0, spanOf = (s, p) => (sum && !series[s].line ? stack.get(s + ':' + p) : [base, valueOf(s, p)]);
  const ends = series.flatMap((s) => points.flatMap((_, p) => spanOf(s.i, p))), round = /^radar|gauge/.test(family), scale = chartScale(Math.min(0, ...ends), Math.max(0, ...ends), round), unit = sum === 'share' ? '%' : '';
  const markText = (v) => chNumber(v) + unit;
  // The levels outside the scale are not drawn.
  const levels = (chart.levels || []).filter((q) => Number.isFinite(q.v) && q.v >= scale.lo && q.v <= scale.hi).map((q) => ({ ...q, fill: color(q.color) || (q.color === 'style:SpecialTextColor' ? '#C2410C' : 'currentColor') }));

  if (/^(pie|donut)$/.test(family)) chRound();
  else if (family === 'funnel') chFunnel();
  else if (family === 'gauge') chGauge();
  else if (plane) chPlane();
  else if (round) chRadar();
  else chAxes();

  // ---------- parts of a circle ----------
  function chRound() {
    const cx = (left + right) / 2, high = bottom - top, cy = (top + bottom) / 2, rings = family === 'donut' ? points.length : 1, one = (p) => series.map((s) => ({ s, v: Math.abs(num(s.i, p)) })).filter((q) => q.v > 0);
    const showing = labels !== 'None' ? one(0).map((q) => label(q.s.i, 0)) : [], most = showing.length ? Math.max(...showing.map(chWidth)) + 22 : 0;
    let R = Math.max(20, Math.min(high / 2 - 2, (right - left) / 2 - 2 - most)), flat = 1, depth = 0;
    if (deep) { flat = 0.71; depth = Math.min(36, R * 0.17); R = Math.max(20, Math.min((high - depth) / 2 / flat - 2, (right - left) / 2 - 2 - most)); }
    // Parts put aside: the circle is smaller by a fifth, a part goes from the middle; of a ring — it is wider.
    const apart = /^(All|Maximum)$/.test(chart.apart || '') && rings === 1 ? chart.apart : '', whole0 = R; if (apart) R /= family === 'donut' ? 1.18 : 1.2;
    const strongest = Math.max(0, ...one(0).map((q) => q.v)), moved = (q) => apart && (apart === 'All' || q.v === strongest), aside = (q) => (moved(q) && family !== 'donut' ? R * 0.161 : 0);
    let shift = [0, 0];
    const mid = cy - depth / 2, spot = (a, r, dy = 0) => [cx + shift[0] + Math.sin(a) * r, mid + shift[1] - Math.cos(a) * r * flat + dy], arc = (a, b, r, back, dy = 0) => { const [x, y] = spot(back ? a : b, r, dy); return `A${chR(r)} ${chR(r * flat)} 0 ${b - a > Math.PI ? 1 : 0} ${back ? 0 : 1} ${chR(x)} ${chR(y)}`; }, dot = ([x, y]) => chR(x) + ' ' + chR(y);
    const tags = [];
    for (let p = 0; p < rings; p++) {
      const parts = one(p), all = parts.reduce((a, q) => a + q.v, 0), hole = R * (chart.hole ?? 0.6), thick = (R - hole) / rings, r0 = family === 'donut' ? R - p * thick : R, inner0 = family === 'donut' ? Math.max(0, r0 - thick) + (rings > 1 ? 1 : 0) : 0;
      let a = 0;
      const cuts = parts.map((q) => { const from = a; a += (q.v / all) * Math.PI * 2; const m = (from + a) / 2, by = parts.length > 1 ? aside(q) : 0, more = family === 'donut' && moved(q) ? whole0 - R : 0; return { ...q, from, to: a, r: r0 + more, inner: inner0 + more, shift: [Math.sin(m) * by, -Math.cos(m) * by * flat] }; });
      // The side of a circle with a depth: what of it looks at the reader.
      if (depth && !p) for (const q of [...cuts].sort((a, b) => a.shift[1] - b.shift[1])) { const r = q.r; shift = q.shift;
        // Of a part put aside the straight sides are seen as well.
        if (apart && parts.length > 1) for (const e of [q.from, q.to]) { const d = `M${dot(spot(e, 0))}L${dot(spot(e, r))}L${dot(spot(e, r, depth))}L${dot(spot(e, 0, depth))}Z`; put(`<path d="${d}" fill="${fillOf(q.s, p)}"/><path d="${d}" fill="#000" fill-opacity=".16"/>`); }
        const from = Math.max(q.from, Math.PI / 2), to = Math.min(q.to, Math.PI * 1.5); if (to > from) { const d = `M${dot(spot(from, r))}${arc(from, to, r)}L${dot(spot(to, r, depth))}${arc(from, to, r, true, depth)}Z`; put(`<path d="${d}" fill="${fillOf(q.s, p)}"/><path d="${d}" fill="#000" fill-opacity=".28"/>`); } }
      for (const q of cuts) {
        const { r, inner } = q; shift = q.shift;
        const whole = q.to - q.from > Math.PI * 2 - 1e-6, d = whole ? `M${dot(spot(0, r))}${arc(0, Math.PI, r)}${arc(Math.PI, Math.PI * 2, r)}` + (inner ? `M${dot(spot(0, inner))}${arc(0, Math.PI, inner)}${arc(Math.PI, Math.PI * 2, inner)}` : '') + 'Z'
          : inner ? `M${dot(spot(q.from, r))}${arc(q.from, q.to, r)}L${dot(spot(q.to, inner))}${arc(q.from, q.to, inner, true)}Z` : `M${dot(spot(0, 0))}L${dot(spot(q.from, r))}${arc(q.from, q.to, r)}Z`;
        put(`<path d="${d}" fill="${fillOf(q.s, p)}"${whole && inner ? ' fill-rule="evenodd"' : ''}${chart.outline ? ' class="ch-edge"' : ''}>${tipOf(q.s.i, p)}</path>`);
        if (!p && labels !== 'None') { const m = (q.from + q.to) / 2, [x, y] = spot(m, r); tags.push({ q, t: label(q.s.i, p), x, y, side: Math.sin(m) < 0 ? -1 : 1, to: mid - Math.cos(m) * r * flat * 1.1 }); }
      }
    }
    // The words go beside the circle, one under another where they would meet.
    for (const side of [-1, 1]) {
      const list = tags.filter((t) => t.side === side && t.t).sort((a, b) => a.to - b.to);
      list.forEach((t, i) => { if (i && t.to < list[i - 1].to + CH_LINE + 1) t.to = list[i - 1].to + CH_LINE + 1; });
      for (let i = list.length - 1, edge = bottom; i >= 0; i--) { if (list[i].to > edge) list[i].to = edge; edge = list[i].to - CH_LINE - 1; }
      for (const t of list) { const x = cx + side * (R + 20), own = chWidth(t.t); put(`<path d="M${chR(t.x)} ${chR(t.y)}L${chR(x)} ${chR(t.to)}H${chR(x + side * own)}" fill="none" stroke="${fillOf(t.q.s, 0)}"/>`); text(x, t.to - 3, t.t, side < 0 ? 'end' : 'start'); }
    }
  }

  // ---------- a funnel ----------
  function chFunnel() {
    const list = series.map((s) => ({ s, v: Math.max(0, num(s.i, 0)) })), n = list.length, x0 = left + 1, x1 = right - 2, wideAll = x1 - x0, cx = (x0 + x1) / 2, high = bottom - top - 2, gap = high * 0.03, most = Math.max(...list.map((q) => q.v), 0), all = list.reduce((a, q) => a + q.v, 0);
    if (!most) return;
    let y = top + 1;
    list.forEach((q, i) => {
      const tall = sum === 'share' ? (high - gap * (n - 1)) * (q.v / all) : (high - gap * (n - 1)) / n, next = list[i + 1] || q;
      let d;
      if (sum === 'share') {
        // The sides go straight to the neck, the neck is a tenth of the height and of the width.
        const neck = top + 1 + high * 0.9, half = (yy) => (yy >= neck ? 0.05 : 0.5 - 0.45 * ((yy - top - 1) / (high * 0.9))) * wideAll, stops = [y, ...(y < neck && y + tall > neck ? [neck] : []), y + tall];
        d = chPath([...stops.map((yy) => [cx - half(yy), yy]), ...stops.reverse().map((yy) => [cx + half(yy), yy])]) + 'Z';
      } else { const a = (q.v / most) * wideAll / 2, b = (next.v / most) * wideAll / 2; d = chPath([[cx - a, y], [cx + a, y], [cx + b, y + tall], [cx - b, y + tall]]) + 'Z'; }
      put(`<path d="${d}" fill="${fillOf(q.s, 0)}"${chart.outline ? ' class="ch-edge"' : ''}>${tipOf(q.s.i, 0)}</path>`);
      if (labels !== 'None') text(cx, y + tall / 2 + 4, label(q.s.i, 0), 'middle');
      y += tall + gap;
    });
  }

  // ---------- a gauge ----------
  function chGauge() {
    const R = Math.min((right - left) / 2 - 6, bottom - top - 24), r = R * 0.85, cx = (left + right) / 2, cy = Math.min(bottom - 12, (top + bottom) / 2 + R / 2 + 18), part = (v) => Math.PI * (1 - (v - scale.lo) / (scale.hi - scale.lo)), spot = (a, q) => [cx + Math.cos(a) * q, cy - Math.sin(a) * q];
    for (const q of [R, r]) put(`<path class="ch-axis" d="M${chR(cx - q)} ${chR(cy)}A${chR(q)} ${chR(q)} 0 0 1 ${chR(cx + q)} ${chR(cy)}"/>`);
    for (const v of scale.marks) { const a = part(v), [x1, y1] = spot(a, r), [x2, y2] = spot(a, R); line(x1, y1, x2, y2, 'ch-axis'); const [x, y] = spot(a, r - 6); text(x, y + 4 + Math.sin(a) * 7, markText(v), Math.cos(a) > 0.2 ? 'end' : Math.cos(a) < -0.2 ? 'start' : 'middle'); }
    for (const s of series) { const a = part(num(s.i, 0)), foot = R * 0.04; put(`<path d="${chPath([spot(a, r), [cx + Math.sin(a) * foot, cy + Math.cos(a) * foot], [cx - Math.sin(a) * foot, cy - Math.cos(a) * foot]])}Z" fill="${fillOf(s, 0)}">${tipOf(s.i, 0)}</path>`); }
    put(`<circle class="ch-hub" cx="${chR(cx)}" cy="${chR(cy)}" r="${chR(R * 0.04)}"/>`);
    if (labels !== 'None') series.forEach((s, i) => text(cx, cy - 24 - (series.length - 1 - i) * CH_LINE, label(s.i, 0), 'middle'));
  }

  // ---------- a radar ----------
  function chRadar() {
    const n = points.length, names = points.map(chWidth), aside = Math.max(0, ...names.filter((_, i) => i && i * 2 !== n)) + 6;
    if (chart.title) { text(6, (top + bottom) / 2, chart.title, 'middle', ` transform="rotate(-90 6 ${chR((top + bottom) / 2)})" dy="4"`); left += CH_LINE; }
    const cx = (left + right) / 2, R = Math.max(20, Math.min((bottom - top - 22) / 2, (right - left) / 2 - Math.min(aside, (right - left) / 4) * (n > 3 ? 1 : 0.8))), cy = top + 21 + R, far = (v) => ((v - scale.lo) / (scale.hi - scale.lo)) * R, spot = (p, q) => { const a = (p / n) * Math.PI * 2; return [cx + Math.sin(a) * q, cy - Math.cos(a) * q]; };
    for (const v of scale.marks) if (v > scale.lo) put(`<circle class="ch-grid" cx="${chR(cx)}" cy="${chR(cy)}" r="${chR(far(v))}"/>`);
    points.forEach((t, p) => { const [x, y] = spot(p, R); line(cx, cy, x, y, 'ch-axis'); const side = Math.sin((p / n) * Math.PI * 2); text(x + (Math.abs(side) < 0.01 ? 0 : side > 0 ? 3 : -3), Math.abs(side) < 0.01 ? (p ? y + 12 : y - 11) : y + 4, t, Math.abs(side) < 0.01 ? 'middle' : side > 0 ? 'start' : 'end'); });
    for (const s of sum ? [...series].reverse() : series) {
      const p = points.map((_, i) => spot(i, far(sum ? stack.get(s.i + ':' + i)[1] : valueOf(s.i, i))));
      put(family === 'radar-area' ? `<path d="${chPath(p)}Z" fill="${s.fill}"${n > 1 ? '' : ' stroke="' + s.fill + '"'}><title>${chEsc(s.t)}</title></path>` : `<path d="${chPath(p)}Z" fill="none" stroke="${s.fill}" stroke-width="2"/>`);
      p.forEach(([x, y], i) => { if (family === 'radar') put(chMarker(s.i % 3, x, y, fillOf(s, i), tipOf(s.i, i))); if (labels !== 'None') text(x, y - 7, label(s.i, i), 'middle'); });
    }
    for (const q of levels) { put(`<circle cx="${chR(cx)}" cy="${chR(cy)}" r="${chR(far(q.v))}" fill="none" stroke="${q.fill}" stroke-width="1.5"/>`); if (q.t) text(cx - 4, cy - far(q.v) - 4, q.t, 'end'); }
    for (const v of scale.marks) { line(cx - 3, cy - far(v), cx, cy - far(v), 'ch-axis'); text(cx - 4, cy - far(v) + 4, markText(v), 'end'); }
  }

  // ---------- everything with two axes ----------
  function chAxes() {
    const under = chart.under || '', bottom0 = bottom, left0 = left;
    if (under) { if (family === 'bar') left += 12.7; else bottom -= 12.7; }
    const turned = family === 'bar', n = points.length, ofLines = /^(line|step|area)$/.test(family), marks = scale.marks.map(markText), longest = Math.max(...marks.map(chWidth)), depth = deep ? 10 : 0;
    const table = chart.table && !turned ? series.length * 12.6 + 0.5 : 0, titled = chart.title ? 12.7 : 0;
    let x0, x1 = right, y0 = top + 6, y1 = bottom - 17.5, turn = 0, skip = 1, names = points;
    const cut = (t, most) => { if (chWidth(t) <= most) return t; let k = t.length; while (k > 1 && chWidth(t.slice(0, k) + '…') > most) k--; return t.slice(0, k) + '…'; };
    if (turned) {
      names = points.map((t) => cut(t, (right - left) * 0.55));
      x0 = left + Math.max(chWidth(marks[0]) / 2, Math.max(0, ...names.map(chWidth)) + 7);
      x1 = right - chWidth(marks[marks.length - 1]) / 2 - 2;
      y0 = top; y1 -= titled;
    } else {
      x0 = left + titled + longest + 7;
      if (table) x0 = Math.max(x0, left + titled + longest + 7, left + Math.max(...series.map((s) => chWidth(s.t))) + 16 + 6);
      if (ofLines && n > 1) { x1 = right - chWidth(points[n - 1]) / 2 - 2; x0 = Math.max(x0, left + chWidth(points[0]) / 2); }
      // Names that do not fit side by side go aslant, then upright, then not all of them.
      const room = (x1 - x0) / Math.max(1, ofLines ? n - 1 : n), most = Math.max(0, ...names.map(chWidth));
      if (!table && most > room && n > 1) {
        turn = room >= CH_LINE * Math.SQRT2 ? 45 : 90;
        names = points.map((t) => cut(t, (bottom - top) * (turn === 45 ? 0.68 : 0.5)));
        const own = Math.max(...names.map(chWidth));
        if (turn === 45) { y1 = bottom - (own + CH_LINE) * Math.SQRT1_2 - 6; x0 = Math.max(x0, left + (chWidth(names[0]) + CH_LINE) * Math.SQRT1_2 - (ofLines ? 0 : room / 2)); if (ofLines) x1 = right - 6; } else { skip = Math.max(1, Math.ceil(CH_LINE / room)); y1 = bottom - own - 7; }
      }
      y1 -= table;
    }
    x1 = Math.max(x0 + 20, x1); y1 = Math.max(y0 + 20, y1);
    // The plane of the picture; the one behind it is `depth` further to the right and up.
    const px1 = x1 - depth, py0 = y0 + depth, along = turned ? py0 : x0, size = turned ? y1 - py0 : px1 - x0, room = size / Math.max(1, ofLines ? n - 1 || 1 : n);
    const val = (v) => (turned ? x0 + ((v - scale.lo) / (scale.hi - scale.lo)) * (px1 - x0) : y1 - ((v - scale.lo) / (scale.hi - scale.lo)) * (y1 - py0));
    if (chart.background && color(chart.background)) out.unshift(`<rect width="${w}" height="${h}" fill="${color(chart.background)}"/>`);
    if (!chart.bare) for (const v of scale.marks) { const q = val(v); if (turned) { if (v !== scale.lo || depth) line(q + depth, y0, q + depth, y1 - depth, 'ch-grid'); if (depth) line(q, y1, q + depth, y1 - depth, 'ch-grid'); } else { line(x0 + depth, q - depth, x1, q - depth, 'ch-grid'); if (depth) line(x0, q, x0 + depth, q - depth, 'ch-grid'); } }

    // ---- bars
    const groups = sum ? 1 : Math.max(1, bars.length), thick = (room * 2) / 3 / groups, later = [];
    const bar = (s, p, k) => {
      const [a, b] = spanOf(s.i, p), from = val(a), to = val(b), start = along + p * room + room / 6 + k * thick, fill = fillOf(s, p), lo = Math.min(from, to), long = Math.abs(to - from), none = !at(s.i, p) || !valueOf(s.i, p);
      const [x, y, ww, hh] = turned ? [lo, start, long, thick] : [start, lo, thick, long];
      if (long > 0.05) {
        if (depth) for (const [d, over, op] of [[[[x, y], [x + depth, y - depth], [x + ww + depth, y - depth], [x + ww, y]], '#fff', 0.35], [[[x + ww, y], [x + ww + depth, y - depth], [x + ww + depth, y + hh - depth], [x + ww, y + hh]], '#000', 0.28]]) put(`<path d="${chPath(d)}Z" fill="${fill}"/><path d="${chPath(d)}Z" fill="${over}" fill-opacity="${op}"/>`);
        put(`<rect x="${chR(x)}" y="${chR(y)}" width="${chR(ww)}" height="${chR(Math.max(hh, 0.5))}" fill="${fill}"${chart.outline ? ' class="ch-edge"' : ''}>${tipOf(s.i, p)}</rect>`);
      }
      const t = labels === 'None' ? '' : label(s.i, p);
      // Nothing put on top of something has no words.
      if (!t || (sum && none && a)) return;
      if (turned) { const inside = long > chWidth(t) + 6; later.push([b < a ? (inside ? to + 3 : to - 3) : inside ? to - 3 : to + 2, start + thick / 2 + 4, t, (b < a) === inside ? 'start' : 'end']); } else { const inside = long > CH_LINE, down = b < a; later.push([start + thick / 2, down ? (inside ? to - 3 : to + 11) : none || !inside ? to - 2 : to + 10, t, 'middle']); }
    };
    if (!ofLines) for (let p = 0; p < n; p++) (sum ? [...bars].sort((a, b) => (num(b.i, p) < 0) - (num(a.i, p) < 0)) : bars).forEach((s, k) => bar(s, p, sum ? 0 : k));
    // ---- lines and areas
    const spotOf = (p) => (ofLines ? (n > 1 ? along + p * room : along + size / 2) : along + (p + 0.5) * room), through = ofLines ? series : series.filter((s) => s.line);
    const trail = (list, back = false) => { const d = chart.smooth && list.length > 2 ? chSmooth(list) : chPath(list); return back ? 'L' + d.slice(1) : d; };
    if (family === 'area') for (const s of series) { const upper = points.map((_, p) => [spotOf(p), val(spanOf(s.i, p)[1])]), lower = points.map((_, p) => [spotOf(p), val(spanOf(s.i, p)[0])]).reverse(); if (n > 1) put(`<path d="${trail(upper)}${sum ? trail(lower, true) : 'L' + chPath(lower).slice(1)}Z" fill="${s.fill}" fill-opacity="${chAlpha(s.i, series.length)}"/>`); }
    for (const s of through) {
      const list = points.map((_, p) => [spotOf(p), val(s.line && !ofLines ? valueOf(s.i, p) : spanOf(s.i, p)[1])]), q = turned ? list.map(([a, b]) => [b, a]) : list;
      const d = family === 'step' ? q.map(([x, y], i) => (i ? `H${chR(x)}V${chR(y)}` : `M${chR(x)} ${chR(y)}`)).join('') : trail(q);
      put(`<path d="${d}" fill="none" stroke="${s.fill}" stroke-width="2" stroke-linejoin="round"><title>${chEsc(s.t)}</title></path>`);
      const many = room < 9;
      q.forEach(([x, y], p) => { if (!many && family !== 'area' && family !== 'step' || n === 1) put(chMarker(s.i % 3, x, y, fillOf(s, p), tipOf(s.i, p))); else put(`<circle class="ch-hit" cx="${chR(x)}" cy="${chR(y)}" r="6">${tipOf(s.i, p)}</circle>`); if (labels !== 'None') later.push([x, Math.max(y - 6, 10), label(s.i, p), 'middle']); });
    }

    for (const q of levels) { const at = val(q.v); put(`<path d="${turned ? `M${chR(at)} ${chR(py0)}V${chR(y1)}` : `M${chR(x0)} ${chR(at)}H${chR(px1)}`}" fill="none" stroke="${q.fill}" stroke-width="1.5"/>`); if (q.t) { if (turned) later.push([at - 2, py0 + 9, q.t, 'end']); else later.push([x0, at - 3.4, q.t, 'start']); } }

    // ---- the axes with their words
    const zero = turned ? y1 : x0, tick = (...a) => { if (!chart.bare) line(...a, 'ch-axis'); };
    if (chart.bare); else if (turned) { line(x0, y1, px1, y1, 'ch-axis'); line(x0, py0, x0, y1, 'ch-axis'); } else { line(x0, y1, px1, y1, 'ch-axis'); line(x0, py0, x0, y1, 'ch-axis'); }
    scale.marks.forEach((v, i) => { const q = val(v); if (turned) { tick(q, y1, q, y1 + 4); text(q, y1 + 17, marks[i], 'middle'); } else { tick(zero - 4, q, zero, q); text(zero - 7, q + 4, marks[i], 'end'); } });
    const stops = ofLines ? points.map((_, p) => spotOf(p)) : Array.from({ length: n + 1 }, (_, i) => along + i * room);
    stops.forEach((q, i) => { if (ofLines ? i % skip : skip > 1 && i % skip) return; if (turned) tick(x0 - 4, q, x0, q); else tick(q, y1, q, y1 + 4); });
    names.forEach((t, p) => {
      if (p % skip) return;
      const q = spotOf(p);
      if (turned) text(x0 - 7, q + 4, t, 'end');
      else if (turn) { const y = y1 + (turn === 45 ? 10.7 : 7), x = turn === 45 ? q : q + 4; text(x, y, t, 'end', ` transform="rotate(-${turn} ${chR(x)} ${chR(y)})"${turn === 45 ? ' dy="4"' : ''}`); } else text(q, y1 + (table ? 11 : 17), t, 'middle');
    });
    if (chart.title) { if (turned) text((x0 + px1) / 2 + 13, y1 + 30, chart.title, 'middle'); else { const y = (y0 + y1) / 2; text(left + 6, y, chart.title, 'middle', ` transform="rotate(-90 ${chR(left + 6)} ${chR(y)})" dy="4"`); } }
    if (under) { if (turned) { const y = (py0 + y1) / 2; text(left0 + 6, y, under, 'middle', ` transform="rotate(-90 ${chR(left0 + 6)} ${chR(y)})" dy="4"`); } else text((x0 + px1) / 2, bottom0 - 0.5, under, 'middle'); }
    if (table) {
      const from = y1 + 12.6, lowest = from + series.length * 12.6, cells = [x0, ...Array.from({ length: n }, (_, i) => x0 + (i + 1) * ((px1 - x0) / n))], side = left;
      for (let i = 0; i <= series.length; i++) line(side, from + i * 12.6, px1, from + i * 12.6, 'ch-axis');
      line(side, from, side, lowest, 'ch-axis');
      for (const x of cells) line(x, y1, x, lowest, 'ch-axis');
      series.forEach((s, i) => { const y = from + i * 12.6; put(`<rect x="${chR(side + 3)}" y="${chR(y + 3.4)}" width="6" height="6" fill="${s.fill}"/>`); text(side + 12, y + 10, s.t); points.forEach((_, p) => text(cells[p + 1] - 1, y + 10, said(s.i, p), 'end')); });
    }
    for (const [x, y, t, anchor] of later) text(x, y, t, anchor);
  }

  // ---------- points on a plane, with a size or without ----------
  function chPlane() {
    // The marks go a tenth of the values further on both sides.
    const over = (list) => { let lo = Math.min(...list), hi = Math.max(...list); if (!list.length) lo = hi = 0; if (hi === lo) { const one = Math.abs(hi) || 1; lo -= one / 2; hi += one / 2; } const all = hi - lo, raw = (all * 1.2) / 12, power = Math.pow(10, Math.floor(Math.log10(raw) + 1e-9)), step = power * [1, 2, 5, 10].find((q) => q * power >= raw * (1 - 1e-9)), from = Math.floor((lo - all / 10) / step + 1e-9), to = Math.ceil((hi + all / 10) / step - 1e-9), marks = []; for (let i = from; i <= to; i++) marks.push(Number((i * step).toPrecision(12))); return { lo: marks[0], hi: marks[marks.length - 1], marks }; };
    const n = points.length, list = along0 ? series.slice(1) : series, spots = list.flatMap((s) => points.map((_, p) => ({ s, p, c: at(s.i, p) })).filter((q) => q.c || along0)), ys = over(spots.map((q) => num(q.s.i, q.p))), xs = along0 ? over(points.map((_, p) => num(0, p))) : null;
    const down = along0 ? along0.t : chart.under || '', marks = ys.marks.map(markText), titled = chart.title ? 12.7 : 0;
    const x0 = left + titled + Math.max(...marks.map(chWidth)) + 7, x1 = Math.max(x0 + 20, right - (xs ? chWidth(markText(xs.hi)) / 2 : 0) - 2), y0 = top + 12, y1 = Math.max(y0 + 20, bottom - 17.5 - (down ? 16.9 : 0)), room = (x1 - x0) / (n + 1);
    const px = (v, p) => (xs ? x0 + ((v - xs.lo) / (xs.hi - xs.lo)) * (x1 - x0) : x0 + (p + 1) * room), py = (v) => y1 - ((v - ys.lo) / (ys.hi - ys.lo)) * (y1 - y0);
    if (chart.background && color(chart.background)) out.unshift(`<rect width="${w}" height="${h}" fill="${color(chart.background)}"/>`);
    const skip = xs ? Math.ceil((Math.max(...xs.marks.map((v) => chWidth(markText(v)))) + 4) / ((x1 - x0) / (xs.marks.length - 1))) : Math.max(1, Math.ceil(CH_LINE * 1.2 / room)), most = Math.max(0, ...points.map(chWidth));
    const stops = xs ? xs.marks.map((v) => [px(v), markText(v)]) : points.map((t, p) => [px(0, p), t]);
    if (!chart.bare) { for (const v of ys.marks) line(x0, py(v), x1, py(v), 'ch-grid'); for (const [x] of stops) line(x, y0, x, y1, 'ch-grid'); line(x0, y1, x1, y1, 'ch-axis'); line(x0, y0, x0, y1, 'ch-axis'); }
    ys.marks.forEach((v, i) => { if (!chart.bare) line(x0 - 4, py(v), x0, py(v), 'ch-axis'); text(x0 - 7, py(v) + 4, marks[i], 'end'); });
    stops.forEach(([x, t], i) => { if (i % skip) return; if (!chart.bare) line(x, y1, x, y1 + 4, 'ch-axis'); const long = !xs && most > room; let own = t; if (long) while (own.length > 2 && chWidth(own + '…') > Math.max(room * skip, 20)) own = own.slice(0, -1); text(x, y1 + 17, own === t ? t : own + '…', 'middle'); });
    if (down) text((x0 + x1) / 2, bottom - 0.5, down, 'middle');
    if (chart.title) { const y = (y0 + y1) / 2; text(left + 6, y, chart.title, 'middle', ` transform="rotate(-90 ${chR(left + 6)} ${chR(y)})" dy="4"`); }
    const sizes = chart.sizes || [], big = Math.max(0, ...sizes.flat().filter((v) => v > 0)), wideOf = (q) => 3.7 + ((y1 - y0) * 0.2 - 3.7) * (big ? Math.sqrt(Math.max(0, (sizes[q.s.i] || [])[q.p] || 0) / big) : 0);
    for (const q of spots) {
      const x = px(num(0, q.p), q.p), y = py(num(q.s.i, q.p));
      if (family === 'bubble') put(`<circle cx="${chR(x)}" cy="${chR(y)}" r="${chR(wideOf(q) / 2)}" fill="${fillOf(q.s, q.p)}" fill-opacity=".71">${tipOf(q.s.i, q.p)}</circle>`); else put(chMarker(q.s.i % 3, x, y, fillOf(q.s, q.p), tipOf(q.s.i, q.p)));
    }
    if (labels !== 'None') for (const q of spots) text(px(num(0, q.p), q.p), py(num(q.s.i, q.p)) + (family === 'bubble' ? 4 : -7), label(q.s.i, q.p), 'middle');
  }

  const about = `${chart.title || 'Диаграмма'}: ` + (series.length > 1 || !points.length ? series.map((s) => s.t).filter(Boolean).slice(0, 12).join(', ') : points.filter(Boolean).slice(0, 12).join(', '));
  return `<svg class="ch" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${chEsc(about)}">${out.join('')}</svg>`;
}
const chAlpha = (i, n) => Math.min(0.8, Math.round((0.4 + 0.2 * (n - 1 - i)) * 100) / 100);
/** The look of what is common to the charts; the words and the axes take the colour of the text of the page. */
export const CHART_CSS = '.ch{display:block;max-width:100%;height:auto;font:11px Arial,sans-serif}.ch text{fill:currentColor}.ch-grid{fill:none;stroke:currentColor;stroke-opacity:.14}.ch-axis{fill:none;stroke:currentColor;stroke-opacity:.36}.ch-hub{fill:#A8A8A8}.ch-edge{stroke:currentColor;stroke-opacity:.6}.ch-hit{fill:transparent}';
