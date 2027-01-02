// ФорматированныйДокумент: paragraphs, texts, line breaks and pictures, the bookmarks over them, its HTML both ways. As 1C 8.5.4
// gives them (bsl-formatted-doc.1c.json); 8.3.27 differs by the shades of the named colours only.
//
// The content is one raw slot «doc»: [{ id, css, align, indent, unit, spacing, kind, items: [{ id, kind: text | br | img, text, span }] }],
// changed by copies. span — { css, url }: the items of one <span> share it, null is a text of its paragraph's own look.
// The characters are counted without the marks of lists; a break, a picture and the end of a paragraph are one each.
import { hostRec, hostRaw, hRaw, hSet, hKnown, hNum, hStr, hOk } from './bsl-host.mjs';
import { itIsEnum } from './bsl-items.mjs';
import { htmlParse } from './bsl-html.mjs';
import { XML_ESC_ATTR } from './bsl-xml.mjs';

let fdLast = 0;
const fdId = () => ++fdLast;
const fdEnum = (text) => ({ k: 'enum', text });
const FD_HEAD = '<!DOCTYPE html>\n<html dir="ltr">\n<head>\n<meta http-equiv="Content-Type" content="text/html; charset=utf-8" />\n<meta http-equiv="X-UA-Compatible" content="IE=Edge" />\n<meta name="format-detection" content="telephone=no" />\n<style type="text/css">\nbody{margin:0;padding:8px;}\np{line-height:1.15;margin:0;white-space:pre-wrap;}\nol,ul{margin-top:0;margin-bottom:0;}\nimg{border:none;}\nli>p{display:inline;}\n</style>\n</head>\n<body>';
// The colours of the palette of 8.5.4 stand for their names in CSS.
const FD_PALETTE = { red: ['Красный', '#a11810'], green: ['Зеленый', '#048f27'], blue: ['Синий', '#004da1'], orange: ['Оранжевый', '#a16108'] };
const FD_COLORS = { black: '#000000', white: '#ffffff', navy: '#000080', silver: '#c0c0c0', maroon: '#800000', olive: '#808000', teal: '#008080', lime: '#00ff00', aqua: '#00ffff', fuchsia: '#ff00ff' };
const FD_ALIGN = { left: 'Лево', right: 'Право', center: 'Центр', justify: 'ПоШирине' };
const FD_KIND = { ul: 'МаркированныйСписок', ol: 'НумерованныйСписок' };
const fdPara = (more) => ({ id: fdId(), css: {}, align: 'Авто', indent: 0, unit: 'pt', spacing: 1.15, kind: 'Обычный', items: [], ...more });
const fdTextItem = (text, span = null) => ({ id: fdId(), kind: 'text', text, span });
const fdBreak = (span = null) => ({ id: fdId(), kind: 'br', text: '\n', span });
const fdLen = (i) => (i.kind === 'text' ? i.text.length : 1);

// ---------- positions ----------
// Where every paragraph and item stands: Map(id -> [from, to]) and the whole length.
function fdPlaces(doc) {
  const out = new Map();
  let at = 0;
  doc.forEach((p, n) => {
    const from = at, last = n === doc.length - 1;
    p.items.forEach((i, k) => {
      const next = p.items[k + 1], begin = i.kind === 'text' ? at : at + 1;
      at += fdLen(i);
      // A text takes in the break or the end of the paragraph after it when they have one look.
      const more = next ? next.kind !== 'text' && next.span === i.span : !last && !i.span;
      out.set(i.id, [begin, at + (more ? 1 : 0)]);
    });
    out.set(p.id, [from, at + (!last && p.items.length ? 1 : 0)]);
    if (!last) at++;
  });
  return { places: out, length: at };
}
// The text from a place to another; without them — with the marks of the lists.
function fdText(doc, from = null, to = null) {
  let at = 0, number = 0;
  const out = [];
  doc.forEach((p, n) => {
    number = p.kind === FD_KIND.ol ? number + 1 : 0;
    const begin = at, text = p.items.map((i) => (i.kind === 'img' ? ' ' : i.text)).join('');
    at += text.length + (n < doc.length - 1 ? 1 : 0);
    const whole = begin + text.length;
    if ((from != null && whole < from) || (to != null && begin > to)) return;
    const mark = from != null && begin <= from ? '' : p.kind === FD_KIND.ul ? '● ' : p.kind === FD_KIND.ol ? number + '. ' : '';
    out.push(mark + text.slice(from == null ? 0 : Math.max(0, from - begin), to == null ? undefined : Math.max(0, to - begin)));
  });
  return out.join('\n');
}
// An item cut in two at a place of its text.
const fdCut = (i, n) => [{ ...i, text: i.text.slice(0, n) }, { ...i, id: fdId(), text: i.text.slice(n) }];
// The paragraph at a place and its items parted there: { n, left, right }.
function fdSplit(doc, pos) {
  let at = 0;
  for (let n = 0; n < doc.length; n++) {
    const p = doc[n], size = p.items.reduce((s, i) => s + fdLen(i), 0);
    if (pos <= at + size || n === doc.length - 1) {
      const left = [], right = [];
      for (const i of p.items) {
        const len = fdLen(i);
        if (at + len <= pos) left.push(i); else if (at >= pos) right.push(i); else { const [a, b] = fdCut(i, pos - at); left.push(a); right.push(b); }
        at += len;
      }
      return { n, left, right };
    }
    at += size + 1;
  }
  return { n: -1, left: [], right: [] };
}

// ---------- the look ----------
const fdCssText = (css) => Object.keys(css).sort().map((k) => k + ': ' + css[k] + ';').join('');
const fdHex = (n) => Math.round(n).toString(16).padStart(2, '0');
function fdColorCss(raw) {
  const t = raw.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(t)) return t;
  if (/^#[0-9a-f]{3}$/.test(t)) return '#' + [...t.slice(1)].map((c) => c + c).join('');
  const m = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(t);
  return m ? '#' + m.slice(1).map((x) => fdHex(Number(x))).join('') : FD_PALETTE[t] ? FD_PALETTE[t][1] : FD_COLORS[t] || null;
}
function fdColor(h, css) {
  if (!css) return h.look('Цвет', []);
  const named = Object.entries(FD_PALETTE).find(([name, [, hex]]) => hex === css || name === css);
  if (named) { const r = h.look('Цвет', []); r.shown = named[1][0]; r.props.set('вид', fdEnum('ВидЦвета.ЦветПалитры')); r.props.set('type', fdEnum('ВидЦвета.ЦветПалитры')); return r; }
  return h.look('Цвет', [1, 3, 5].map((i) => hNum(parseInt(css.slice(i, i + 2), 16))));
}
function fdFont(h, css, held) {
  if (held) return held;
  const r = h.look('Шрифт', []), name = (css['font-family'] || '').split(',')[0].trim().replace(/^['"]|['"]$/g, ''), size = /^([\d.]+)pt$/.exec(css['font-size'] || ''), deco = css['text-decoration'] || '', fixed = !!name && !!size;
  const flag = (on, off) => (on ? h.bool(true) : off && fixed ? h.bool(false) : h.UNDEF);
  const put = (ru, en, v) => { r.props.set(ru, v); r.props.set(en, v); };
  r.exactType = true;
  put('имя', 'name', h.str(name)); put('размер', 'size', hNum(size ? Number(size[1]) : -1)); put('масштаб', 'scale', hNum(100));
  put('жирный', 'bold', flag(css['font-weight'] === 'bold', css['font-weight'] === 'normal')); put('наклонный', 'italic', flag(css['font-style'] === 'italic', css['font-style'] === 'normal'));
  put('подчеркивание', 'underline', flag(/underline/.test(deco), /none/.test(deco))); put('зачеркивание', 'strikeout', flag(/line-through/.test(deco), /none/.test(deco)));
  put('вид', 'type', fdEnum('ВидШрифта.' + (fixed ? 'Абсолютный' : 'АвтоШрифт')));
  r.fontOf = [h.str(name), hNum(size ? Number(size[1]) : -1), ...['bold', 'italic', 'underline', 'strikeout'].map((k) => r.props.get(k)), hNum(100)];
  r.styledFont = !name;
  r.shown = (fixed ? name + ', ' + size[1] : 'Авто') + (css['font-weight'] === 'bold' ? ', полужирный' : '');
  return r;
}
const FD_FONT = ['font-family', 'font-size', 'font-style', 'font-weight', 'text-decoration'];
// The font the code gives: whole for an element of a document, what it turns on for a part of a formatted string.
function fdFontCss(font, whole) {
  const f = font && font.fontOf;
  if (!f) return null;
  const on = (i) => !!f[i] && f[i].v === true, css = {}, lines = (on(4) ? ' underline' : '') + (on(5) ? ' line-through' : ''), size = f[1] && f[1].v > 0 ? f[1].v : 0;
  if (f[0] && f[0].v) css['font-family'] = f[0].v;
  if (size) css['font-size'] = Math.trunc(size) + 'pt'; else if (whole) css['font-size'] = '100%';
  if (whole || on(3)) css['font-style'] = on(3) ? 'italic' : 'normal';
  if (whole || on(2)) css['font-weight'] = on(2) ? 'bold' : 'normal';
  if (whole || lines) css['text-decoration'] = whole ? 'none' + lines : lines.trim();
  return css;
}
const FD_WEB = { 'красный': '#ff0000', 'синий': '#0000ff', 'зеленый': '#008000', 'черный': '#000000', 'белый': '#ffffff', 'серый': '#808080', 'желтый': '#ffff00', 'оранжевый': '#ffa500', 'серебряный': '#c0c0c0', 'розовый': '#ffc0cb' };
function fdColorOf(v) {
  if (!v) return null;
  if (v.k === 'enum' && /^Web(Цвета|Colors)\./i.test(v.text)) return FD_WEB[v.text.replace(/^.*\./, '').toLowerCase()] || null;
  if (v.k === 'rec' && v.props) { const c = ['красный', 'зеленый', 'синий'].map((k) => v.props.get(k)); if (c.every((x) => x && x.k === 'num')) return c[0].v < 0 ? '' : '#' + c.map((x) => fdHex(x.v)).join(''); }
  return null;
}

// ---------- HTML ----------
function fdHtml(doc) {
  let out = '', list = null;
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const close = () => { if (list) out += '\n</' + list + '>'; list = null; };
  for (const p of doc) {
    const tag = p.kind === FD_KIND.ul ? 'ul' : p.kind === FD_KIND.ol ? 'ol' : null;
    let body = '', open = null;
    const shut = () => { if (open) body += open.url ? '</a>' : '</span>'; open = null; };
    for (const i of p.items) {
      if (i.kind === 'text' && !i.text) continue;
      if (i.kind === 'img' && i.picture) return null;
      if (i.span !== open) { shut(); if (i.span) { const css = fdCssText(i.span.css); body += i.span.url ? `<a href="${i.span.url}"${css ? ` style="${css.replace(/"/g, '&quot;')}"` : ''}>` : `<span style="${css.replace(/"/g, '&quot;')}">`; open = i.span; } }
      body += i.kind === 'br' ? '<br>' : i.kind === 'img' ? `<img${i.height ? ` height="${i.height}"` : ''} src="${i.src}" style="border:none;"${i.width ? ` width="${i.width}"` : ''}/>` : esc(i.text);
    }
    shut();
    const align = Object.keys(FD_ALIGN).find((k) => FD_ALIGN[k] === p.align);
    const style = fdCssText(p.css) + (p.spacing !== 1.15 ? 'line-height: ' + p.spacing + ';' : '') + (align ? 'text-align: ' + align + ';' + (align === 'justify' ? 'white-space:normal;' : '') : '') + (p.indent ? 'margin-left: ' + p.indent + p.unit + ';' : '') + (tag ? 'display:inline;' : '');
    const text = '\n<p' + (style ? ` style="${style.replace(/"/g, '&quot;')}"` : '') + '>' + (body || '<br>') + '</p>';
    if (tag !== list) { close(); if (tag) { out += '\n<' + tag + '>'; list = tag; } }
    out += tag ? '\n<li>' + text + '\n</li>' : text;
  }
  close();
  return FD_HEAD + out + '\n</body>\n</html>';
}
const FD_BLOCKS = new Set('address blockquote center dd div dl dt fieldset form h1 h2 h3 h4 h5 h6 li ol p pre table ul'.split(' '));
const FD_LOOK = { b: ['font-weight', 'bold'], strong: ['font-weight', 'bold'], i: ['font-style', 'italic'], u: ['text-decoration', 'underline'], s: ['text-decoration', 'line-through'], strike: ['text-decoration', 'line-through'] };
function fdStyle(text) {
  const css = {}, rest = {};
  for (const part of String(text || '').split(';')) {
    const at = part.indexOf(':');
    if (at < 0) continue;
    const k = part.slice(0, at).trim().toLowerCase(), v = part.slice(at + 1).trim(), l = v.toLowerCase();
    if (k === 'color' || k === 'background-color') { const c = fdColorCss(v); if (c) css[k] = c; } else if (k === 'font-family') css[k] = v;
    else if (k === 'font-size') { const m = /^([\d.]+)(pt|px|%)$/.exec(l); if (m) css[k] = m[2] === 'px' ? Math.round(Number(m[1]) * 0.75) + 'pt' : l; } else if (k === 'font-weight') { if (/^(bold|normal)$/.test(l)) css[k] = l; } else if (k === 'font-style') { if (/^(italic|normal)$/.test(l)) css[k] = l; } else if (k === 'text-decoration') { if (/^(none|underline|line-through|\s)+$/.test(l)) css[k] = l; } else rest[k] = l;
  }
  return { css, rest };
}
function fdParse(html, pictures) {
  const doc = [];
  const attr = (n, k) => { const a = (n.attrs || []).find((x) => x.name.toLowerCase() === k); return a ? a.value : null; };
  const para = (n, kind) => {
    const { css, rest } = fdStyle(n && attr(n, 'style')), p = fdPara({ css, kind }), align = rest['text-align'] || (n && attr(n, 'align') || '').toLowerCase(), left = /^(-?[\d.]+)(pt|px)$/.exec(rest['margin-left'] || '');
    if (FD_ALIGN[align]) p.align = FD_ALIGN[align];
    if (left) { p.indent = Number(left[1]); p.unit = left[2]; }
    if (/^[\d.]+$/.test(rest['line-height'] || '')) p.spacing = Number(rest['line-height']);
    doc.push(p);
    return p;
  };
  // block: { take() — its paragraph }, span — the look of the inline elements around.
  const walk = (n, block, span, kind) => {
    for (const x of n.children || []) {
      if (x.kind === 'text') {
        if (/^\s*$/.test(x.value) && /\n/.test(x.value) && !/\u00a0/.test(x.value)) continue;
        block.take().items.push(fdTextItem(x.value.replace(/\n/g, ' '), span));
      } else if (x.kind !== 'el' || /^(head|script|style|title)$/.test(x.name)) continue;
      else if (x.name === 'br') block.take().items.push(fdBreak(span));
      else if (x.name === 'img') {
        const src = attr(x, 'src') || '', known = pictures && pictures.get(src.toLowerCase());
        block.take().items.push({ id: fdId(), kind: 'img', text: ' ', span, src: known ? '' : src, value: known || null, width: Number(attr(x, 'width')) || 0, height: Number(attr(x, 'height')) || 0 });
      } else if (FD_BLOCKS.has(x.name)) {
        const own = x.name === 'ul' || x.name === 'ol' ? FD_KIND[x.name] : kind;
        let made = null;
        const mine = { take: () => (made ||= para(x, own)) };
        if (x.name === 'p') { if (block.item && !block.item.used) { block.item.used = true; } mine.take(); }
        walk(x, mine, null, own);
        // A paragraph of a break alone is empty.
        if (made && made.items.length === 1 && made.items[0].kind === 'br') made.items = [];
        block.reset && block.reset();
      } else {
        let css = { ...(span ? span.css : {}) }, url = span ? span.url : '';
        const was = JSON.stringify([css, url]), look = FD_LOOK[x.name], own = fdStyle(attr(x, 'style')).css;
        if (look) css[look[0]] = look[0] === 'text-decoration' && css[look[0]] ? [...new Set([...css[look[0]].split(' '), look[1]])].sort((a) => (a === 'underline' ? -1 : 1)).join(' ') : look[1];
        if (x.name === 'font') { if (attr(x, 'color')) css.color = attr(x, 'color'); if (attr(x, 'face')) css['font-family'] = attr(x, 'face'); if (attr(x, 'size')) css['font-size'] = ({ 3: '100%', 5: '112%' })[attr(x, 'size')] || '100%'; }
        css = { ...css, ...own };
        if (x.name === 'a' && attr(x, 'href')) url = attr(x, 'href');
        walk(x, block, JSON.stringify([css, url]) === was ? span : { css, url }, kind);
      }
    }
  };
  let body = null;
  walk(htmlParse(html), { take: () => (body ||= para(null, 'Обычный')), reset: () => { body = null; } }, null, 'Обычный');
  return doc;
}

// ---------- the elements ----------
const fdDoc = (rec) => hRaw(rec, 'doc');
const fdPut = (h, rec, doc) => hSet(h, rec, 'doc', doc ? hostRaw(doc) : null);
function fdFind(rec, id) { const doc = fdDoc(rec); if (!doc) return null; for (const p of doc) { if (p.id === id) return { p, node: p }; const i = p.items.find((x) => x.id === id); if (i) return { p, node: i }; } return undefined; }
const fdEdit = (h, rec, id, f) => fdPut(h, rec, fdDoc(rec).map((p) => (p.id === id ? f(p) : p.items.some((i) => i.id === id) ? { ...p, items: p.items.map((i) => (i.id === id ? f(i) : i)) } : p)));
function fdMark(h, rec, pos) { const m = hostRec(h, 'ЗакладкаФорматированногоДокумента', { closed: true }, { pos: pos == null ? { k: 'unknown', text: 'Позиция' } : hNum(pos) }); m.of = rec; (rec.marks ||= []).push(m); return m; }
// The bookmarks after a place move with the text.
function fdShift(h, rec, from, to, size) {
  for (const m of rec.marks || []) { const x = hKnown(m, 'pos'); if (x == null || x <= from) continue; hSet(h, m, 'pos', hNum(x >= to ? x + size - (to - from) : from)); }
}
const FD_TYPES = { text: 'Текст', br: 'ПереводСтроки', img: 'Картинка' };
function fdNode(h, rec, node) {
  const key = node.id, made = (rec.nodes ||= new Map()).get(key);
  if (made) return made;
  const r = hostRec(h, (node.items ? 'Параграф' : FD_TYPES[node.kind]) + 'ФорматированногоДокумента', FD_NODE, {});
  r.of = rec; r.id = key;
  rec.nodes.set(key, r);
  return r;
}
const FD_PROPS = new Map([['begin', 'закладканачала beginbookmark'], ['end', 'закладкаконца endbookmark'], ['parent', 'родитель parent'], ['items', 'элементы items'], ['align', 'горизонтальноеположение horizontalalign'], ['spacing', 'междустрочныйинтервал linespacing'],
  ['indent', 'отступ indent'], ['type', 'типпараграфа paragraphtype'], ['text', 'текст text'], ['url', 'навигационнаяссылка url'], ['color', 'цветтекста textcolor'], ['back', 'цветфона backcolor'], ['font', 'шрифт font'], ['picture', 'картинка picture'], ['height', 'высота height'], ['width', 'ширина width']].flatMap(([k, v]) => v.split(' ').map((n) => [n, k])));
const FD_HAS = { para: 'begin end items align spacing indent type', text: 'begin end parent text url color back font', br: 'begin end parent', img: 'begin end parent url picture height width' };
const FD_NODE = {
  closed: true,
  get(h, rec, l) {
    const k = FD_PROPS.get(l), at = fdFind(rec.of, rec.id);
    if (!k) return undefined;
    if (at === null) return null;
    if (!at) return h.UNDEF;
    const { p, node } = at;
    if (!FD_HAS[node.items ? 'para' : node.kind].split(' ').includes(k)) return undefined;
    const css = { ...p.css, ...(node.span ? node.span.css : {}) };
    switch (k) {
      case 'begin': case 'end': return fdMark(h, rec.of, fdPlaces(fdDoc(rec.of)).places.get(node.id)[k === 'end' ? 1 : 0]);
      case 'parent': return fdNode(h, rec.of, p);
      case 'items': return fdList(h, rec.of, node.id);
      case 'align': return fdEnum('ГоризонтальноеПоложение.' + node.align);
      case 'type': return fdEnum('ТипПараграфа.' + node.kind);
      case 'spacing': return hNum(node.spacing);
      case 'indent': return hNum(node.indent);
      case 'text': return h.str(node.text);
      case 'url': return h.str(node.span ? node.span.url || '' : '');
      case 'color': return fdColor(h, css.color);
      case 'back': return fdColor(h, css['background-color']);
      case 'font': return fdFont(h, css);
      case 'picture': return node.value || h.str(node.src);
      default: return hNum(node[k] || 0);
    }
  },
  set(h, rec, l, value, name) {
    const k = FD_PROPS.get(l), at = fdFind(rec.of, rec.id);
    if (!k || (at && !FD_HAS[at.node.items ? 'para' : at.node.kind].split(' ').includes(k))) return false;
    if (/^(begin|end|parent|items)$/.test(k)) h.fail('Поле объекта недоступно для записи (' + name + ')', h.hostNode);
    if (!at) return true;
    const wrong = () => h.fail('Несоответствие типов', h.hostNode), lose = () => { fdPut(h, rec.of, null); return true; }, put = (f) => { fdEdit(h, rec.of, rec.id, f); return true; };
    if (value.k === 'unknown') return lose();
    const look = (drop, css) => put((i) => { const own = { ...(i.span ? i.span.css : {}) }; for (const c of drop) delete own[c]; return { ...i, span: { css: { ...own, ...css }, url: i.span ? i.span.url : '' } }; });
    switch (k) {
      case 'align': if (!itIsEnum(value, 'ГоризонтальноеПоложение', 'HorizontalAlign')) wrong(); return put((p) => ({ ...p, align: value.text.replace(/^.*\./, '') }));
      case 'type': if (!itIsEnum(value, 'ТипПараграфа', 'FormattedDocumentParagraphType|ParagraphType')) wrong(); return put((p) => ({ ...p, kind: value.text.replace(/^.*\./, '') }));
      case 'spacing': case 'indent': if (value.k !== 'num') wrong(); return put((p) => ({ ...p, [k]: value.v, ...(k === 'indent' ? { unit: 'pt' } : {}) }));
      case 'text': { const t = value.k === 'str' ? value.v : h.text(value); return t == null ? lose() : put((i) => ({ ...i, text: t })); }
      case 'url': { const t = value.k === 'str' ? value.v : h.text(value); return t == null ? lose() : put((i) => ({ ...i, span: t || (i.span && Object.keys(i.span.css).length) ? { css: i.span ? i.span.css : {}, url: t } : null })); }
      case 'color': case 'back': { if (value.k !== 'rec' && value.k !== 'enum') wrong(); const c = fdColorOf(value), at2 = k === 'color' ? 'color' : 'background-color'; return c == null ? lose() : look([at2], c ? { [at2]: c } : {}); }
      case 'font': { if (value.k !== 'rec') wrong(); const css = fdFontCss(value, true); return css ? look(FD_FONT, css) : lose(); }
      case 'picture': return put((i) => ({ ...i, value, src: value.k === 'str' ? value.v : i.src, picture: value.k !== 'str' }));
      default: if (value.k !== 'num') wrong(); return put((i) => ({ ...i, [k]: value.v }));
    }
  },
};
// The elements of the document (its paragraphs) or of a paragraph.
function fdList(h, rec, id) { const r = hostRec(h, 'КоллекцияЭлементовФорматированногоДокумента', FD_LIST, {}); r.of = rec; r.id = id; return r; }
const fdListOf = (rec) => { const doc = fdDoc(rec.of); if (!doc) return null; if (!rec.id) return doc; const p = doc.find((x) => x.id === rec.id); return p ? p.items : []; };
const fdListPut = (h, rec, list) => (rec.id ? fdEdit(h, rec.of, rec.id, (p) => ({ ...p, items: list })) : fdPut(h, rec.of, list));
const fdKind = (x) => (x && x.k === 'type' ? ((/^(Параграф|Текст|ПереводСтроки|Картинка)ФорматированногоДокумента$/i.exec(x.name || x.text || '') || [])[1] || '').toLowerCase() : '');
// What a value put into a paragraph makes: items by the lines of its text.
function fdMade(h, value, kind, nth, spans) {
  if (kind === 'переводстроки') return [fdBreak(spans ? spans[0] : null)];
  if (kind === 'картинка') { if (!value || value.k !== 'str') h.fail(`Недопустимое значение параметра (параметр номер '${nth}')`, h.hostNode); return [{ id: fdId(), kind: 'img', text: ' ', span: null, src: value.v, value: null, width: 0, height: 0 }]; }
  if (!value || value.omitted || value.k === 'undef') return [];
  const t = value.k === 'str' ? value.v : value.formatted != null ? value.formatted : h.text(value);
  if (t == null) return null;
  return t.split('\n').flatMap((line, i) => [...(i ? [fdBreak()] : []), ...(line || !i ? [fdTextItem(line, !i && spans ? spans[0] : null)] : [])]).filter((i) => i.kind !== 'text' || i.text);
}
const FD_LIST = {
  closed: true,
  outOfRange: 'Индекс находится за границами массива',
  items(h, rec) { const list = fdListOf(rec); return list ? list.map((x) => fdNode(h, rec.of, x)) : null; },
  method(h, rec, l, args) {
    const list = fdListOf(rec);
    if (!list) return ['добавить', 'add', 'вставить', 'insert', 'удалить', 'delete', 'сдвинуть', 'move', 'количество', 'count', 'получить', 'get', 'индекс', 'indexof'].includes(l) ? null : undefined;
    const at = (x) => { const n = x && x.k === 'num' ? Math.trunc(x.v) : x && x.host === FD_NODE ? list.findIndex((i) => i.id === x.id) : -1; return n < 0 || n >= list.length ? h.fail('Индекс находится за границами массива', h.hostNode) : n; };
    switch (l) {
      case 'количество': case 'count': return hNum(list.length);
      case 'получить': case 'get': return fdNode(h, rec.of, list[at(args[0])]);
      case 'индекс': case 'indexof': return hNum(args[0] && args[0].host === FD_NODE ? list.findIndex((i) => i.id === args[0].id) : -1);
      case 'добавить': case 'add': case 'вставить': case 'insert': {
        const into = /^(вст|ins)/.test(l), [value, type] = into ? args.slice(1) : args, kind = fdKind(type), n = into && args[0] && args[0].k === 'num' ? Math.max(0, Math.min(list.length, Math.trunc(args[0].v))) : list.length;
        if (rec.id && kind === 'параграф') h.fail(`Несоответствие типов (параметр номер '${into ? 3 : 2}')`, h.hostNode);
        const made = rec.id ? fdMade(h, value, kind, into ? 2 : 1, null) : [fdPara()];
        if (!made) { fdPut(h, rec.of, null); return null; }
        fdListPut(h, rec, [...list.slice(0, n), ...made, ...list.slice(n)]);
        return made.length ? fdNode(h, rec.of, made[made.length - 1]) : h.UNDEF;
      }
      case 'удалить': case 'delete': { const n = at(args[0]); fdListPut(h, rec, list.filter((_, i) => i !== n)); return h.UNDEF; }
      case 'сдвинуть': case 'move': {
        const n = at(args[0]), by = args[1] && args[1].k === 'num' ? Math.trunc(args[1].v) : 0, rest = list.filter((_, i) => i !== n), to = Math.max(0, Math.min(rest.length, n + by));
        fdListPut(h, rec, [...rest.slice(0, to), list[n], ...rest.slice(to)]);
        return h.UNDEF;
      }
      default: return undefined;
    }
  },
};

// ---------- the document ----------
// An object of the range of a found text.
const FD_RANGE = { closed: true, get: (h, rec, l) => ({ begin: rec.begin, end: rec.end })[FD_PROPS.get(l)] };
/** What a formatted string is made of: [{ text, css, url }]; null — not known. */
export function formattedParts(h, args) {
  const inner = (x) => (!x || x.omitted || x.k === 'undef' ? [] : x.k === 'str' ? [{ text: x.v, css: {}, url: '' }] : x.k === 'rec' && x.formatted != null ? x.richParts || null : x.k === 'array' && !x.conds.some(Boolean) ? (() => { const all = x.items.map((y) => inner(h.force(y))); return all.includes(null) ? null : all.flat(); })() : null);
  const many = args.length > 1 && args[1] && !args[1].omitted && (args[1].k === 'str' || args[1].formatted != null);
  if (many) { const all = args.map(inner); return all.includes(null) ? null : all.flat(); }
  const list = inner(args[0]), [, font, color, back, url] = args, css = {};
  if (!list) return null;
  if (hOk(font)) { const f = fdFontCss(font, false); if (!f) return null; Object.assign(css, f); }
  for (const [v, k] of [[color, 'color'], [back, 'background-color']]) if (hOk(v)) { const c = fdColorOf(v); if (c == null) return null; if (c) css[k] = c; }
  const link = hOk(url) ? hStr(url) : '';
  if (link == null) return null;
  return list.map((p) => ({ text: p.text, css: { ...css, ...p.css }, url: p.url || link }));
}
function fdOfParts(parts) {
  const doc = [fdPara()];
  for (const p of parts) {
    const span = p.url || Object.keys(p.css).length ? { css: p.css, url: p.url } : null;
    p.text.split('\n').forEach((line, i) => { if (i) doc.push(fdPara()); if (line) doc[doc.length - 1].items.push(fdTextItem(line, span)); });
  }
  return doc;
}
// What a page shows of the document: the links and the pictures of the web only.
function fdView(doc) {
  const spans = new Map(), safe = (u, test) => (test.test(u || '') ? XML_ESC_ATTR(u) : '');
  const span = (s) => { if (s && !spans.has(s)) spans.set(s, { ...s, url: safe(s.url, /^https?:/i) }); return s && spans.get(s); };
  const html = fdHtml(doc.map((p) => ({ ...p, items: p.items.map((i) => ({ ...i, picture: undefined, src: i.kind === 'img' ? safe(i.src, /^(https?:|data:image\/)/i) : i.src, span: span(i.span) })) })));
  return html.slice(html.indexOf('<body') + 1).replace(/^[^>]*>/, '').replace(/<\/body>\s*<\/html>\s*$/, '');
}
const FD_DOC = {
  describe(h, rec) { const doc = hRaw(rec, 'doc'); return doc ? { type: 'formatted', text: fdText(doc), formatted: fdView(doc) } : { unknown: true, type: 'formatted' }; },
  closed: true,
  get(h, rec, l) { return l === 'элементы' || l === 'items' ? fdList(h, rec, null) : undefined; },
  set(h, rec, l, value, name) { if (l === 'элементы' || l === 'items') h.fail('Поле объекта недоступно для записи (' + name + ')', h.hostNode); return false; },
  method(h, rec, l, args) {
    const doc = fdDoc(rec), wrong = (n) => h.fail(`Несоответствие типов (параметр номер '${n}')`, h.hostNode), few = () => h.fail('Недостаточно фактических параметров', h.hostNode);
    const mark = (x, n, or) => { if (!hOk(x)) return or; if (x.k === 'unknown') return null; if (!x.of || !x.state.has('pos')) wrong(n); return hKnown(x, 'pos') ?? null; };
    switch (l) {
      case 'установитьhtml': case 'sethtml': {
        if (args.length < 2) few();
        const t = hStr(args[0]), held = args[1];
        if (t == null && args[0].k !== 'unknown') wrong(1);
        if (held.k !== 'struct' && held.k !== 'unknown') wrong(2);
        rec.nodes = null;
        fdPut(h, rec, t == null || held.k === 'unknown' ? null : fdParse(t, new Map([...held.map].map(([k, f]) => [k, h.force(f.value)]))));
        return h.UNDEF;
      }
      case 'установитьформатированнуюстроку': case 'setformattedstring': {
        const x = args[0];
        if (!x) few();
        if (x.k !== 'unknown' && !(x.k === 'rec' && x.type === 'ФорматированнаяСтрока')) wrong(1);
        fdPut(h, rec, x.richParts ? fdOfParts(x.richParts) : null);
        return h.UNDEF;
      }
      case 'получитьформатированнуюстроку': case 'getformattedstring': {
        if (!doc) return null;
        const r = h.newRec('ФорматированнаяСтрока');
        r.exactType = true; r.formatted = fdText(doc);
        r.richParts = doc.flatMap((p, n) => [...(n ? [{ text: '\n', css: {}, url: '' }] : []), ...p.items.map((i) => ({ text: i.text, css: { ...p.css, ...(i.span ? i.span.css : {}) }, url: i.span ? i.span.url : '' }))]);
        return r;
      }
      case 'получитьhtml': case 'gethtml': {
        if (args.length < 2) few();
        const t = doc && fdHtml(doc);
        h.assign(0, t == null ? null : h.str(t)); h.assign(1, t == null ? null : h.structOf([], false));
        return h.UNDEF;
      }
      case 'записать': case 'write': {
        const p = hStr(args[0]), kind = args[1] && args[1].k === 'enum' ? args[1].text.replace(/^.*\./, '').toLowerCase() : 'html';
        if (p != null) h.writeFile(p, !doc ? null : kind === 'html' ? fdHtml(doc) : kind === 'txt' ? fdText(doc) : null);
        return h.UNDEF;
      }
      case 'получитьтекст': case 'gettext': {
        const from = mark(args[0], 1, undefined), to = mark(args[1], 2, undefined);
        return !doc || from === null || to === null ? null : h.str(fdText(doc, from, to));
      }
      case 'получитьзакладкуначала': case 'getbeginbookmark': return fdMark(h, rec, 0);
      case 'получитьзакладкуконца': case 'getendbookmark': return fdMark(h, rec, doc ? fdPlaces(doc).length : null);
      case 'получитьзакладкупопозиции': case 'getpositionbookmark': { if (!args.length) few(); const n = args[0].k === 'num' ? Math.trunc(args[0].v) : null; return fdMark(h, rec, doc && n != null ? Math.max(0, Math.min(fdPlaces(doc).length, n)) : null); }
      case 'получитьпозициюпозакладке': case 'getbookmarkposition': { if (!args.length) few(); const n = mark(args[0], 1, null); return n == null ? null : hNum(n); }
      case 'найтитекст': case 'findtext': {
        const t = hStr(args[0]), flag = (x, or) => (!hOk(x) ? or : x.k === 'bool' ? x.v : null), from = mark(args[1], 2, 0), to = mark(args[2], 3, Infinity), on = flag(args[3], true), loose = flag(args[4], true);
        if (!args.length) few();
        if (!doc || t == null || from === null || to === null || on === null || loose === null) return null;
        // Backwards 1C finds next to nothing: a place of one letter only.
        if (!on) return t.length > 1 || to === Infinity ? h.UNDEF : null;
        const fold = (x) => (loose ? x.toLowerCase() : x);
        let at = 0;
        for (const p of doc) {
          const text = p.items.map((i) => i.text).join(''), n = t ? fold(text).indexOf(fold(t), Math.max(0, from - at)) : -1;
          if (n >= 0 && at + n + t.length <= to) { const r = hostRec(h, 'ОбластьФорматированногоДокумента', FD_RANGE, {}); r.begin = fdMark(h, rec, at + n); r.end = fdMark(h, rec, at + n + t.length); return r; }
          at += text.length + 1;
        }
        return h.UNDEF;
      }
      case 'добавить': case 'add': case 'вставить': case 'insert': {
        const into = /^(вст|ins)/.test(l), [value, type] = into ? args.slice(1) : args, kind = fdKind(type), nth = into ? 3 : 2;
        if (args.length < (into ? 2 : 1)) few();
        const pos = into ? mark(args[0], 1, 0) : doc ? fdPlaces(doc).length : null;
        if (hOk(type) && type.k !== 'unknown' && (!kind || kind === 'параграф')) h.fail(`Недопустимое значение параметра (параметр номер '${nth}')`, h.hostNode);
        if (!doc || pos === null) { fdPut(h, rec, null); return null; }
        const all = doc.length ? doc : [fdPara()], { n, left, right } = fdSplit(all, pos);
        // What is inserted takes the look of the text before it, at the start of a paragraph — of the one after it.
        const by = !into ? null : left.length ? left[left.length - 1].span : n > 0 && right.length ? right[0].span : null;
        const made = fdMade(h, value, kind, into ? 2 : 1, [by]);
        if (!made) { fdPut(h, rec, null); return null; }
        if (!made.length) return h.UNDEF;
        fdPut(h, rec, all.map((p, i) => (i === n ? { ...p, items: [...left, ...made, ...right] } : p)));
        fdShift(h, rec, pos, pos, made.reduce((s, i) => s + fdLen(i), 0));
        return fdNode(h, rec, made[made.length - 1]);
      }
      case 'удалить': case 'delete': {
        const from = mark(args[0], 1, 0), to = mark(args[1], 2, doc ? fdPlaces(doc).length : null);
        if (!doc || from === null || to === null) { fdPut(h, rec, null); return h.UNDEF; }
        if (!hOk(args[0]) && !hOk(args[1])) { fdPut(h, rec, []); fdShift(h, rec, 0, to, 0); return h.UNDEF; }
        if (to <= from) return h.UNDEF;
        const a = fdSplit(doc, from), b = fdSplit(doc, to);
        fdPut(h, rec, doc.flatMap((p, i) => (i === a.n ? [{ ...p, items: [...a.left, ...b.right] }] : i > a.n && i <= b.n ? [] : [p])));
        fdShift(h, rec, from, to, 0);
        return h.UNDEF;
      }
      case 'получитьэлементы': case 'getitems': case 'сформироватьэлементы': case 'generateitems': {
        const from = mark(args[0], 1, 0), to = mark(args[1], 2, doc ? fdPlaces(doc).length : null);
        if (!doc || from === null || to === null) return null;
        let now = doc;
        if (/^(сф|ge.er)/.test(l)) { for (const pos of [from, to]) { const { n, left, right } = fdSplit(now, pos); now = now.map((p, i) => (i === n ? { ...p, items: [...left, ...right] } : p)); } fdPut(h, rec, now); }
        const { places } = fdPlaces(now);
        return h.array(now.flatMap((p) => p.items).filter((i) => { const [x, y] = places.get(i.id); return x < to && y > from; }).map((i) => fdNode(h, rec, i)));
      }
      default: return undefined;
    }
  },
};
export const newFormattedDocument = (h) => hostRec(h, 'ФорматированныйДокумент', FD_DOC, { doc: hostRaw([]) });
