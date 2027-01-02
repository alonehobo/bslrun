// HTML as 1C reads and writes it (ЧтениеHTML, ДокументHTML, ЗаписьHTML): the rules of libxml2, taken from 1C by asking it of every
// pair of elements (bsl-dom.1c.json). The tree of a text, the classes of the elements and their properties.

// The elements without an end; the element open -> the ones that close it.
const HTML_EMPTY = new Set('area base basefont br col frame hr img input isindex link meta param'.split(' '));
const HTML_CLOSED = new Map([
  ['a', 'a fieldset table td th'],
  ['address', 'dd dl dt form li ul'],
  ['b i', 'center p td th'],
  ['big s small strike tt', 'p'],
  ['caption', 'col colgroup tbody tfoot thead tr'],
  ['colgroup', 'colgroup tbody tfoot thead tr'],
  ['dd', 'dt'],
  ['dir menu', 'dd dl dt form ul'],
  ['dl', 'form li'],
  ['dt', 'dd dl'],
  ['font', 'center td th'],
  ['form', 'form'],
  ['h1 h2 h3 h4 h5 h6', 'fieldset form li p table'],
  ['legend', 'fieldset'],
  ['li', 'li'],
  ['listing pre xmp', 'dd dl dt fieldset form li table ul'],
  ['ol', 'form ul'],
  ['option', 'optgroup option'],
  ['p', 'address blockquote caption center col colgroup dd dir div dl dt fieldset form frameset h1 h2 h3 h4 h5 h6 hr li listing menu ol p pre table tbody td tfoot th title tr ul xmp'],
  ['script', 'noscript'],
  ['span', 'td th'],
  ['style title', 'frameset'],
  ['tbody thead', 'tbody tfoot'],
  ['td th', 'tbody td tfoot th tr'],
  ['tfoot', 'tbody'],
  ['tr', 'tbody tfoot tr'],
  ['u', 'p td th'],
  ['ul', 'address form menu ol pre'],
  ['head', 'a abbr acronym address b bdo big blockquote body br center cite code dd dfn dir div dl dt em fieldset font form frameset h1 h2 h3 h4 h5 h6 hr i iframe img kbd li listing map menu ol p pre q s samp small span strike strong sub sup table tt u ul var xmp'],
].flatMap(([open, by]) => open.split(' ').map((n) => [n, new Set(by.split(' '))])));
// An end closes the ones open inside it that are not stronger.
const HTML_STRENGTH = { div: 150, td: 160, th: 160, tr: 170, thead: 180, tbody: 180, tfoot: 180, table: 190, head: 200, body: 200, html: 220 };
const htmlStrength = (n) => HTML_STRENGTH[n] || 100;
// Where spaces before a tag are a text: the first in such an element, or after such an element.
const HTML_SPACED = new Set('a abbr acronym address applet b bdo big blockquote body button caption center cite code dd del dfn div dt em font form h1 h2 h3 h4 h5 h6 i iframe ins kbd label legend li noframes noscript object p pre q s samp small span strike strong td th tt u var'.split(' '));
const HTML_ENTITIES = new Map(('quot 34 amp 38 apos 39 lt 60 gt 62 OElig 338 oelig 339 Scaron 352 scaron 353 Yuml 376 fnof 402 circ 710 tilde 732 '
  + 'Alpha 913 Beta 914 Gamma 915 Delta 916 Epsilon 917 Zeta 918 Eta 919 Theta 920 Iota 921 Kappa 922 Lambda 923 Mu 924 Nu 925 Xi 926 Omicron 927 Pi 928 Rho 929 Sigma 931 Tau 932 Upsilon 933 Phi 934 Chi 935 Psi 936 Omega 937 '
  + 'alpha 945 beta 946 gamma 947 delta 948 epsilon 949 zeta 950 eta 951 theta 952 iota 953 kappa 954 lambda 955 mu 956 nu 957 xi 958 omicron 959 pi 960 rho 961 sigmaf 962 sigma 963 tau 964 upsilon 965 phi 966 chi 967 psi 968 omega 969 thetasym 977 upsih 978 piv 982 '
  + 'ensp 8194 emsp 8195 thinsp 8201 zwnj 8204 zwj 8205 lrm 8206 rlm 8207 ndash 8211 mdash 8212 lsquo 8216 rsquo 8217 sbquo 8218 ldquo 8220 rdquo 8221 bdquo 8222 dagger 8224 Dagger 8225 bull 8226 hellip 8230 permil 8240 prime 8242 Prime 8243 lsaquo 8249 rsaquo 8250 oline 8254 frasl 8260 euro 8364 '
  + 'image 8465 weierp 8472 real 8476 trade 8482 alefsym 8501 larr 8592 uarr 8593 rarr 8594 darr 8595 harr 8596 crarr 8629 lArr 8656 uArr 8657 rArr 8658 dArr 8659 hArr 8660 forall 8704 part 8706 exist 8707 empty 8709 nabla 8711 isin 8712 notin 8713 ni 8715 prod 8719 sum 8721 minus 8722 lowast 8727 radic 8730 prop 8733 infin 8734 '
  + 'ang 8736 and 8743 or 8744 cap 8745 cup 8746 int 8747 there4 8756 sim 8764 cong 8773 asymp 8776 ne 8800 equiv 8801 le 8804 ge 8805 sub 8834 sup 8835 nsub 8836 sube 8838 supe 8839 oplus 8853 otimes 8855 perp 8869 sdot 8901 lceil 8968 rceil 8969 lfloor 8970 rfloor 8971 lang 9001 rang 9002 loz 9674 spades 9824 clubs 9827 hearts 9829 diams 9830')
  .split(' ').reduce((out, x, i, all) => { if (i % 2) out.push([all[i - 1], Number(x)]); return out; }, [])
  .concat('nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'.split(' ').map((n, i) => [n, 160 + i])));
const HTML_LOGICAL = new Set('checked compact declare defer disabled ismap multiple nohref noresize noshade nowrap readonly selected'.split(' '));
const HTML_BLANK = /^[ \t\r\n]*$/;

// The tree: { kind, name, attrs: [{ name, value }], children, value }; a doctype has publicId and systemId.
export function htmlParse(s) {
  s = s.replace(/\r\n?/g, '\n');
  const doc = { kind: 'doc', name: '#document', children: [] };
  const open = [];
  let at = 0, head = false, body = false, doctype = null, started = false;
  const top = () => open[open.length - 1], name = () => (open.length ? top().name : null);
  const root = () => doc.children.find((n) => n.kind === 'el');
  const add = (n) => { (open.length ? top() : n.kind === 'el' && root() ? root() : doc).children.push(n); return n; };
  const push = (tag, attrs = []) => { const n = add({ kind: 'el', name: tag, attrs, children: [] }); if (tag === 'head') head = true; if (tag === 'body') body = true; open.push(n); return n; };
  const autoClose = (tag) => { while (open.length && HTML_CLOSED.has(name()) && HTML_CLOSED.get(name()).has(tag)) open.pop(); };
  const implied = (tag) => {
    if (tag === 'html') return;
    if (!open.length) push('html');
    if (tag === 'body' || tag === 'head') return;
    if (open.length <= 1 && /^(script|style|meta|link|title|base)$/.test(tag)) { if (!head && !body) push('head'); } else if (!/^(noframes|frame|frameset)$/.test(tag) && !body && !open.some((n) => n.name === 'body' || n.name === 'head')) push('body');
  };
  const paragraph = () => { if (!open.length || name() === 'html' || name() === 'head') { autoClose('p'); implied('p'); push('p'); } };
  const put = (t) => { const k = top().children, last = k[k.length - 1]; if (last && last.kind === 'text') last.value += t; else k.push({ kind: 'text', name: '#text', value: t }); };
  // A text of spaces before a tag that means nothing.
  const blank = (t) => {
    if (!HTML_BLANK.test(t)) return false;
    if (at >= s.length) return true;
    if (s[at] !== '<') return false;
    if (!open.length || name() === 'html' || name() === 'head') return true;
    if (name() === 'body' && doctype && /^-\/\/W3C\/\/DTD HTML 4(\.01)?\/\/EN$/i.test(doctype.publicId || '')) return true;
    const last = top().children.filter((n) => n.kind !== 'comment').pop();
    return last ? last.kind !== 'text' && !HTML_SPACED.has(last.name) : !HTML_SPACED.has(name());
  };
  const characters = (t) => { if (!t || blank(t)) return; paragraph(); put(t); };
  const code = (n) => (n === 9 || n === 10 || n === 13 || (n >= 32 && n <= 0xd7ff) || (n >= 0xe000 && n <= 0xfffd) || (n >= 0x10000 && n <= 0x10ffff) ? String.fromCodePoint(n) : '');
  // &…; at i: the text and where it ends.
  const reference = (i) => {
    const num = /&#(?:[xX]([0-9a-fA-F]*)|([0-9]*));?/y;
    num.lastIndex = i;
    const m = num.exec(s);
    if (m) return [code(m[1] !== undefined ? parseInt(m[1] || '0', 16) : Number(m[2] || 0)), num.lastIndex];
    const word = /&([a-zA-Z_:][\w:.-]*)(;?)/y;
    word.lastIndex = i;
    const w = word.exec(s);
    if (!w) return ['&', i + 1];
    return w[2] && HTML_ENTITIES.has(w[1]) ? [String.fromCodePoint(HTML_ENTITIES.get(w[1])), word.lastIndex] : ['&' + w[1], word.lastIndex - w[2].length];
  };
  const word = (i) => { const r = /[a-zA-Z_:.][\w:.-]*/y; r.lastIndex = i; const m = r.exec(s); return m ? m[0].toLowerCase() : ''; };
  const spaces = () => { while (at < s.length && ' \t\n'.includes(s[at])) at++; };
  const attributes = () => {
    const out = [];
    for (spaces(); at < s.length && s[at] !== '>' && !s.startsWith('/>', at); spaces()) {
      const n = word(at);
      if (!n) { const from = at; while (at < s.length && !' \t\n>'.includes(s[at]) && !s.startsWith('/>', at)) at++; if (at === from) at++; continue; }
      at += n.length;
      spaces();
      let value = HTML_LOGICAL.has(n) ? n : '';
      if (s[at] === '=') {
        at++;
        spaces();
        const quote = s[at] === '"' || s[at] === "'" ? s[at++] : '';
        value = '';
        while (at < s.length && (quote ? s[at] !== quote : !' \t\n>'.includes(s[at]))) { if (s[at] === '&') { const [t, end] = reference(at); value += t; at = end; } else value += s[at++]; }
        if (quote) at++;
      }
      if (!out.some((a) => a.name === n)) out.push({ name: n, value });
    }
    return out;
  };
  const start = () => {
    const tag = word(at + 1);
    if (!tag) { while (at < s.length && s[at] !== '>') at++; at++; return; }
    at += 1 + tag.length;
    autoClose(tag);
    implied(tag);
    const attrs = attributes();
    const lost = (tag === 'html' && open.length) || (tag === 'head' && open.length !== 1) || (tag === 'body' && open.some((n) => n.name === 'body'));
    const short = s.startsWith('/>', at);
    at += short ? 2 : 1;
    if (lost) return;
    push(tag, attrs);
    if (short || HTML_EMPTY.has(tag)) { open.pop(); return; }
    if (tag !== 'script' && tag !== 'style') return;
    const end = new RegExp('</' + tag, 'gi');
    end.lastIndex = at;
    const m = end.exec(s), text = s.slice(at, m ? m.index : s.length);
    if (text) top().children.push({ kind: 'cdata', name: '#cdata-section', value: text });
    at = m ? m.index : s.length;
  };
  const finish = () => {
    const tag = word(at + 2);
    at += 2 + tag.length;
    if (!tag) return;
    while (at < s.length && s[at] !== '>') at++;
    at++;
    if (!open.some((n) => n.name === tag)) return;
    for (let i = open.length - 1; open[i].name !== tag; i--) if (htmlStrength(open[i].name) > htmlStrength(tag)) return;
    while (open.pop().name !== tag);
  };
  while (at < s.length) {
    if (s[at] !== '<') {
      if (!started) { spaces(); if (at >= s.length || s[at] === '<') continue; }
      started = true;
      if (s[at] === '&') { const [t, end] = reference(at); at = end; if (t) { paragraph(); put(t); } continue; }
      const from = at;
      while (at < s.length && s[at] !== '<' && s[at] !== '&') at++;
      characters(s.slice(from, at));
      continue;
    }
    if (s.startsWith('<!--', at)) { const end = s.indexOf('-->', at + 4); if (end >= 0) add({ kind: 'comment', name: '#comment', value: s.slice(at + 4, end) }); at = end < 0 ? s.length : end + 3; started = true; continue; }
    if (/^<!doctype/i.test(s.slice(at, at + 9)) && !open.length && !root()) {
      const m = /^<!doctype\s*([a-z_:][\w:.-]*)?\s*(?:(public)\s*(?:"([^"]*)"|'([^']*)')\s*(?:"([^"]*)"|'([^']*)')?|(system)\s*(?:"([^"]*)"|'([^']*)'))?[^>]*>?/i.exec(s.slice(at));
      at += m[0].length;
      if (!doctype) doctype = { kind: 'dtd', name: m[1] || 'html', publicId: m[3] ?? m[4], systemId: m[5] ?? m[6] ?? m[8] ?? m[9] };
      continue;
    }
    started = true;
    if (s[at + 1] === '/') finish();
    else if (s[at + 1] === '!' ) { while (at < s.length && s[at] !== '>') at++; at++; } else if (s[at + 1] === '?') {
      const end = s.indexOf('>', at), m = /^<\?([a-zA-Z_:][\w:.-]*)\s*([\s\S]*)$/.exec(s.slice(at, end < 0 ? s.length : end));
      if (m && end >= 0) add({ kind: 'pi', name: m[1], value: m[2] });
      at = end < 0 ? s.length : end + 1;
    } else if (/[a-zA-Z_:\u0080-\uffff]/.test(s[at + 1] || '')) start();
    else if (at + 1 >= s.length) at++;
    else { at++; paragraph(); put('<'); }
  }
  doc.children.unshift(doctype || { kind: 'dtd', name: 'html', publicId: '-//W3C//DTD HTML 4.0 Transitional//EN', systemId: 'http://www.w3.org/TR/REC-html40/loose.dtd' });
  return doc;
}

// The classes of the elements and what they give: Name EnglishName attribute; - the one read and not written, #n a number, #b a logical one,
// #c a collection, ! read only, ~ written by a name it is not read by.
const HTML_CLASSES = {
  html: 'ЭлементРазметкаHTML|Версия Version version',
  form: 'ЭлементФормаHTML|Имя Name name|Цель Target target|ТипСодержимого EncType enctype|Элементы Elements !c|Действие Action action|Длина Length !n|Метод Method method|ПоддерживаемыеНаборыЗнаков AcceptCharset acceptCharset~',
  input: 'ЭлементВводаHTML|Выравнивание Align align|Источник Src src|Имя Name name|ТолькоПросмотр ReadOnly -#b|КлавишаДоступа AccessKey accesskey|АльтернативныйТекст Alt alt|Недоступен Disabled -#b|Значение Value value|Тип Type type|ФлажокУстановлен Checked -#b|ПорядокОбхода TabIndex -#n|ИспользоватьКарту UseMap useMap|МаксимальнаяДлина MaxLength -#n|ПоддерживаемыеТипыСодержания Accept accept~|Размер Size -#n',
  object: 'ЭлементОбъектHTML|Выравнивание Align align|Рамка Border border|Ширина Width width|Имя Name name|Тип Type type|ПорядокОбхода TabIndex -#n|ИспользоватьКарту UseMap useMap|БазаКода CodeBase codebase|ГоризонтальныйОтступ Hspace -#n|Код Code code|Архив Archive archive|ВертикальныйОтступ Vspace vspace#n|Высота Height height|ТипКода CodeType codetype|Объявление Declare -#b|Данные Data data|СообщениеПриЗагрузке StandBy standby',
  applet: 'ЭлементАплетHTML|Выравнивание Align align|Ширина Width width|Имя Name name|АльтернативныйТекст Alt alt|Объект Object object|БазаКода CodeBase codebase|ГоризонтальныйОтступ Hspace -#n|Код Code code|Архив Archive archive|ВертикальныйОтступ Vspace -#n|Высота Height height',
  td: 'ЭлементЯчейкаТаблицыHTML|Выравнивание Align align|ЦветФона BgColor bgcolor|Ширина Width width|ВертикальноеПоложение VAlign valign|Высота Height height|Заголовки Headers headers|Ось Axis axis|ОбъединениеКолонок ColSpan -#n|ИндексЯчейки CellIndex !n-1|НеПереносить NoWrap -#b|ОбластьВидимости Scope scope|ОбъединениеСтрок RowSpan -#n|Сокращение Abbr abbr',
  script: 'ЭлементСкриптHTML|Источник Src src|Тип Type type|НаборСимволов Charset charset|ОтложитьИсполнение Defer -#b|Событие Event event|Текст Text -',
  head: 'ЭлементЗаголовокHTML|Профиль Profile profile',
  iframe: 'ЭлементПлавающийФреймHTML|Ширина Width width|Источник Src src|РамкаФрейма FrameBorder frameborder|Прокрутка Scrolling scrolling|ВысотаПоля MarginHeight marginheight|Имя Name name|Описание LongDesc longdesc|ШиринаПоля MarginWidth marginwidth|Высота Height height|Положение Align align',
  body: 'ЭлементТелоHTML|ЦветФона BgColor bgcolor|Связь Link link|АктивнаяСсылка ALink alink|ПосещеннаяСсылка Vlink vlink|Фон Background background|ЦветТекста Text -',
  hr: 'ЭлементЛинияHTML|Цвет Color color',
  img: 'ЭлементКартинкаHTML|Выравнивание Align align|Рамка Border border|Ширина Width -#n|Источник Src src|Имя Name name|Описание LongDesc longDesc|АльтернативныйТекст Alt alt|ИспользоватьКарту UseMap useMap|ГоризонтальныйОтступ Hspace -#n|ВертикальныйОтступ Vspace -#n|Высота Height -#n|ЯвляетсяКартой IsMap -#b',
  frameset: 'ЭлементНаборФреймовHTML|Колонки Cols cols|Строки Rows rows',
  meta: 'ЭлементМетаHTML|Имя Name name|ЭквивалентHTTP HttpEquiv httpEquiv~|Содержание Content content|Схема Scheme scheme',
  button: 'ЭлементКнопкаHTML|Имя Name name|КлавишаДоступа AccessKey accessKey~|Недоступен Disabled -#b|Значение Value -|Тип Type type|ПорядокОбхода TabIndex -#n',
  link: 'ЭлементСвязьHTML|Недоступен Disabled -#b|Тип Type type|Гиперссылка Href href|Цель Target target|ОбратнаяСсылка Rev rev|НаборСимволов Charset charset|БазовыйЯзык Hreflang hreflang|Носитель Media media|Отношение Rel rel',
  div: 'ЭлементБлокHTML|Выравнивание Align align',
  pre: 'ЭлементФорматированногоТекстаHTML|Ширина Width width',
  frame: 'ЭлементФреймHTML|Источник Src src|РамкаФрейма FrameBorder frameborder|Прокрутка Scrolling scrolling|ВысотаПоля MarginHeight marginheight|Имя Name name|Описание LongDesc longdesc|ФиксированныйРазмер NoResize -#b|ШиринаПоля MarginWidth marginwidth',
  table: 'ЭлементТаблицаHTML|Выравнивание Align align|Линии Rules rules|ОтступДоЯчейки CellPadding cellpadding|Фрейм Frame frame|Рамка Border border|Сводка Summary summary|РасстояниеМеждуЯчейками CellSpacing cellspacing|ЦветФона BgColor bgcolor|Ширина Width width',
  a: 'ЭлементЯкорьHTML|Имя Name name|КлавишаДоступа AccessKey accessKey~|Тип Type type|ПорядокОбхода TabIndex -#n|Гиперссылка Href href|Цель Target target|ОбратнаяСсылка Rev rev|НаборСимволов Charset charset|БазовыйЯзык Hreflang hreflang|Отношение Rel rel|Координаты Coords coords|Очертание Shape shape',
  embed: '|Выравнивание Align align|Ширина Width width|Источник Src src|Имя Name name|Тип Type type|Высота Height height',
  tr: 'ЭлементСтрокаТаблицыHTML|Выравнивание Align align|ЦветФона BgColor bgcolor|ВертикальноеПоложение VAlign valign|ИндексСтроки RowIndex !n-1|Ячейки Cells !c',
};
const HTML_COMMON = 'Идентификатор Id id|ИмяКласса ClassName class|Заголовок Title title|Язык Lang lang';
const htmlMembers = new Map();
export const htmlClass = (tag) => (Object.hasOwn(HTML_CLASSES, tag) && HTML_CLASSES[tag].split('|')[0]) || 'ЭлементHTML';
export function htmlMember(tag, l) {
  if (!htmlMembers.has(tag)) {
    const own = Object.hasOwn(HTML_CLASSES, tag) ? HTML_CLASSES[tag].split('|').slice(1) : [], m = new Map();
    for (const line of [...HTML_COMMON.split('|'), ...own]) {
      const [ru, en, a] = line.split(' '), [, closed, attr, odd, kind, none] = /^(!?)([\w-]*?)(~?)(?:(?:#|(?<=^!))([nbc])(-1)?)?$/.exec(/^!/.test(a) ? a : a.replace(/^-$/, '-'));
      const d = { attr: /^-?$/.test(attr) ? en.toLowerCase() : attr, kind: kind || 's', closed: !!closed, odd: !!odd, none: none ? -1 : 0 };
      m.set(ru.toLowerCase(), d); m.set(en.toLowerCase(), d);
    }
    htmlMembers.set(tag, m);
  }
  return htmlMembers.get(tag).get(l);
}

// ---------- ЗаписьHTML ----------
const htmlText = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// n by the questions: kids(n), attrs(n) — [name, value], value(n).
export function htmlWrite(n, ask) {
  if (n.kind === 'doc' || n.kind === 'frag') return ask.kids(n).map((c) => htmlWrite(c, ask)).join('');
  if (n.kind === 'dtd') return '<!DOCTYPE ' + n.name + (n.publicId != null ? ' PUBLIC "' + n.publicId + '"' : n.systemId != null ? ' SYSTEM "' + n.systemId + '"' : '') + '>';
  if (n.kind === 'text') return htmlText(ask.value(n));
  if (n.kind === 'cdata') return ask.value(n);
  if (n.kind === 'comment') return '<!--' + ask.value(n) + '-->';
  if (n.kind === 'pi') return '<?' + n.name + ' ' + ask.value(n) + '?>';
  if (n.kind !== 'el') return '&' + n.name + ';';
  return '<' + n.name + ask.attrs(n).map(([a, v]) => ' ' + a + '="' + htmlText(v).replace(/"/g, '&quot;') + '"').join('') + '>' + (n.name === 'br' ? '' : ask.kids(n).map((c) => htmlWrite(c, ask)).join('') + '</' + n.name + '>');
}
