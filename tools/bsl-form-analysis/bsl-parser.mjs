// BSL (1C:Enterprise language) parser: source -> AST for static analysis.
// Covers module variables, methods with annotations, all statements and
// expressions. Preprocessor directives are resolved for the server or thin client context
// (parseModule options.context); #Удаление blocks of
// &ИзменениеИКонтроль methods are dropped, #Вставка blocks kept. A method that
// fails to parse is skipped up to its end keyword and listed in module.errors.

// Without a prototype: an identifier such as Constructor is not a keyword.
const KEYWORDS = Object.assign(Object.create(null), {
  'процедура': 'PROC', 'procedure': 'PROC', 'конецпроцедуры': 'ENDPROC', 'endprocedure': 'ENDPROC',
  'функция': 'FUNC', 'function': 'FUNC', 'конецфункции': 'ENDFUNC', 'endfunction': 'ENDFUNC',
  'экспорт': 'EXPORT', 'export': 'EXPORT', 'знач': 'VAL', 'val': 'VAL', 'перем': 'VAR', 'var': 'VAR',
  'если': 'IF', 'if': 'IF', 'тогда': 'THEN', 'then': 'THEN', 'иначеесли': 'ELSIF', 'elsif': 'ELSIF',
  'иначе': 'ELSE', 'else': 'ELSE', 'конецесли': 'ENDIF', 'endif': 'ENDIF',
  'для': 'FOR', 'for': 'FOR', 'каждого': 'EACH', 'each': 'EACH', 'из': 'IN', 'in': 'IN',
  'по': 'TO', 'to': 'TO', 'цикл': 'DO', 'do': 'DO', 'конеццикла': 'ENDDO', 'enddo': 'ENDDO',
  'пока': 'WHILE', 'while': 'WHILE', 'прервать': 'BREAK', 'break': 'BREAK',
  'продолжить': 'CONTINUE', 'continue': 'CONTINUE', 'возврат': 'RETURN', 'return': 'RETURN',
  'попытка': 'TRY', 'try': 'TRY', 'исключение': 'EXCEPT', 'except': 'EXCEPT',
  'конецпопытки': 'ENDTRY', 'endtry': 'ENDTRY', 'вызватьисключение': 'RAISE', 'raise': 'RAISE',
  'новый': 'NEW', 'new': 'NEW', 'и': 'AND', 'and': 'AND', 'или': 'OR', 'or': 'OR', 'не': 'NOT', 'not': 'NOT',
  'истина': 'TRUE', 'true': 'TRUE', 'ложь': 'FALSE', 'false': 'FALSE',
  'неопределено': 'UNDEF', 'undefined': 'UNDEF', 'null': 'NULL',
  'перейти': 'GOTO', 'goto': 'GOTO', 'добавитьобработчик': 'ADDHANDLER', 'addhandler': 'ADDHANDLER',
  'удалитьобработчик': 'REMOVEHANDLER', 'removehandler': 'REMOVEHANDLER',
  'асинх': 'ASYNC', 'async': 'ASYNC', 'ждать': 'AWAIT', 'await': 'AWAIT',
});

// Preprocessor symbols that hold where the code runs: on the server, or in
// the thin client (the form's client handlers). The other platforms (web,
// mobile, thick ordinary client) are taken as absent.
const SYMBOLS = {
  server: new Set(['сервер', 'насервере', 'server', 'atserver']),
  client: new Set(['клиент', 'наклиенте', 'тонкийклиент', 'client', 'atclient', 'thinclient']),
  external: new Set(['внешнеесоединение', 'externalconnection']),
};

// Whether the client compilation of a module differs from the server one:
// the text the preprocessor keeps for each (a file may start with a BOM; a
// branch need not name the client: #Если Сервер Тогда .. #Иначе).
export function hasClientBranches(source) {
  const text = source.replace(/^﻿/, '');
  if (!/^[ \t]*#[ \t]*(?:Если|If)[ \t(]/imu.test(text)) return false;
  const norm = text.replace(/\r\n?/g, '\n');
  return preprocess(norm, 'server') !== preprocess(norm, 'client');
}

// Replaces preprocessor lines and inactive regions with empty lines so that
// line numbers stay valid. context: server | client | external.
// Only the directive lines are visited; the text between two of them is
// copied whole or reduced to its line breaks.
export function preprocess(source, context = 'server') {
  if (source.indexOf('#') < 0) return source;
  const symbols = SYMBOLS[context] || SYMBOLS.server;
  const stack = []; // { taken, parentActive }
  let deleting = 0;
  let active = true;
  let out = '';
  let last = 0;
  const keep = (to) => {
    if (active && !deleting) out += source.slice(last, to);
    else for (let k = source.indexOf('\n', last); k >= 0 && k < to; k = source.indexOf('\n', k + 1)) out += '\n';
  };
  for (const m of source.matchAll(/^[^\S\n]*#[^\S\n]*([\p{L}_]+)([^\n]*)$/gmu)) {
    keep(m.index);
    last = m.index + m[0].length;
    const word = m[1].toLowerCase();
    const rest = m[2];
    if (word === 'если' || word === 'if') {
      const parentActive = active;
      const value = parentActive && evalDirective(rest, symbols);
      stack.push({ taken: value, parentActive });
      active = value;
    } else if (word === 'иначеесли' || word === 'elsif') {
      const top = stack[stack.length - 1];
      if (top) {
        const value = top.parentActive && !top.taken && evalDirective(rest, symbols);
        if (value) top.taken = true;
        active = value;
      }
    } else if (word === 'иначе' || word === 'else') {
      const top = stack[stack.length - 1];
      if (top) { active = top.parentActive && !top.taken; top.taken = true; }
    } else if (word === 'конецесли' || word === 'endif') {
      const top = stack.pop();
      active = top ? top.parentActive : true;
    } else if (word === 'удаление' || word === 'delete') {
      deleting++;
    } else if (word === 'конецудаления' || word === 'enddelete') {
      if (deleting) deleting--;
    }
  }
  keep(source.length);
  return out;
}

function evalDirective(text, symbols) {
  const expr = text.replace(/(тогда|then)\s*$/i, '').trim();
  const tokens = expr.match(/[\p{L}_]+|\(|\)/gu) || [];
  let p = 0;
  const peek = () => (tokens[p] || '').toLowerCase();
  function or() { let v = and(); while (peek() === 'или' || peek() === 'or') { p++; const r = and(); v = v || r; } return v; }
  function and() { let v = not(); while (peek() === 'и' || peek() === 'and') { p++; const r = not(); v = v && r; } return v; }
  function not() { if (peek() === 'не' || peek() === 'not') { p++; return !not(); } return atom(); }
  function atom() {
    if (peek() === '(') { p++; const v = or(); if (peek() === ')') p++; return v; }
    const word = peek(); p++;
    return symbols.has(word);
  }
  try { return or(); } catch { return false; }
}

function isIdentStart(c) {
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || (c >= 0x400 && c <= 0x4ff)
    || (c > 127 && /\p{L}/u.test(String.fromCharCode(c)));
}
function isIdentPart(c) {
  return isIdentStart(c) || (c >= 48 && c <= 57);
}

// Tokens of src from offset `from` (line `line0`), one per next(); the eof
// token repeats. skipToMethodEnd() passes a method body without making tokens.
function createLexer(src, from = 0, line0 = 1) {
  const n = src.length;
  let i = from;
  let line = line0;

  // At an opening quote: past the literal with "" escapes and |continuation
  // lines; its value when `want`.
  function string(want) {
    i++;
    let value = '';
    let run = i;
    for (;;) {
      if (i >= n) { if (want) value += src.slice(run, i); break; }
      const ch = src.charCodeAt(i);
      if (ch === 34) {
        if (want) value += src.slice(run, i);
        if (src.charCodeAt(i + 1) === 34) { if (want) value += '"'; i += 2; run = i; continue; }
        i++;
        break;
      }
      if (ch === 10) {
        if (want) value += src.slice(run, i);
        // continuation: skip blanks and comment lines, expect '|'
        let j = i + 1;
        let l = line + 1;
        for (;;) {
          while (j < n && (src.charCodeAt(j) === 32 || src.charCodeAt(j) === 9 || src.charCodeAt(j) === 13)) j++;
          if (src.charCodeAt(j) === 47 && src.charCodeAt(j + 1) === 47) {
            while (j < n && src.charCodeAt(j) !== 10) j++;
            if (j < n) { j++; l++; continue; }
          }
          if (j < n && src.charCodeAt(j) === 10) { j++; l++; continue; }
          break;
        }
        if (src.charCodeAt(j) === 124) { if (want) value += '\n'; i = j + 1; line = l; run = i; continue; }
        break; // unterminated: end the literal at the line end
      }
      if (ch === 13) { if (want) value += src.slice(run, i); i++; run = i; continue; }
      i++;
    }
    return value;
  }

  function next() {
    while (i < n) {
      const c = src.charCodeAt(i);
      if (c === 10) { line++; i++; continue; }
      if (c === 32 || c === 9 || c === 13 || c === 0xfeff || c === 0xa0) { i++; continue; }
      if (c === 47 && src.charCodeAt(i + 1) === 47) { // comment
        while (i < n && src.charCodeAt(i) !== 10) i++;
        continue;
      }
      const start = i;
      const startLine = line;
      if (isIdentStart(c)) {
        i++;
        while (i < n && isIdentPart(src.charCodeAt(i))) i++;
        const text = src.slice(start, i);
        const kw = KEYWORDS[text.toLowerCase()];
        return { type: kw ? 'kw' : 'id', kw, text, s: start, e: i, line: startLine };
      }
      if (c >= 48 && c <= 57) {
        while (i < n && src.charCodeAt(i) >= 48 && src.charCodeAt(i) <= 57) i++;
        if (src.charCodeAt(i) === 46) { // 12.5 and 1000. are both numbers
          i++;
          while (i < n && src.charCodeAt(i) >= 48 && src.charCodeAt(i) <= 57) i++;
        }
        return { type: 'num', value: Number(src.slice(start, i)), raw: src.slice(start, i), s: start, e: i, line: startLine };
      }
      if (c === 34) { // string with "" escapes and |continuation lines
        const value = string(true);
        return { type: 'str', value, s: start, e: i, line: startLine };
      }
      if (c === 39) { // date literal
        i++;
        while (i < n && src.charCodeAt(i) !== 39 && src.charCodeAt(i) !== 10) i++;
        const value = (src.slice(start + 1, i).replace(/\D/g, '') + '00000000000000').slice(0, 14);
        if (src.charCodeAt(i) === 39) i++;
        return { type: 'date', value, s: start, e: i, line: startLine };
      }
      if (c === 38) { // annotation &Name or &Name("arg")
        i++;
        const ns = i;
        while (i < n && isIdentPart(src.charCodeAt(i))) i++;
        return { type: 'anno', text: src.slice(ns, i), s: start, e: i, line: startLine };
      }
      const c2 = src.charCodeAt(i + 1);
      if ((c === 60 && (c2 === 61 || c2 === 62)) || (c === 62 && c2 === 61)) { // <= <> >=
        i += 2;
        return { type: 'op', text: src.slice(start, i), s: start, e: i, line: startLine };
      }
      i++;
      return { type: 'op', text: src[start], s: start, e: i, line: startLine };
    }
    return { type: 'eof', s: n, e: n, line };
  }

  // Moves to the next КонецПроцедуры/КонецФункции token that is not a member
  // or a label name (after '.' or '~'), scanning literals and comments as
  // next() does; false at the end of the source.
  function skipToMethodEnd() {
    let prev = 0;
    while (i < n) {
      const c = src.charCodeAt(i);
      if (c === 10) { line++; i++; continue; }
      if (c === 32 || c === 9 || c === 13 || c === 0xfeff || c === 0xa0) { i++; continue; }
      if (c === 47 && src.charCodeAt(i + 1) === 47) {
        while (i < n && src.charCodeAt(i) !== 10) i++;
        continue;
      }
      if (isIdentStart(c)) {
        const start = i;
        i++;
        while (i < n && isIdentPart(src.charCodeAt(i))) i++;
        const len = i - start;
        if ((len === 11 || len === 12 || len === 14) && prev !== 46 && prev !== 126) {
          const kw = KEYWORDS[src.slice(start, i).toLowerCase()];
          if (kw === 'ENDPROC' || kw === 'ENDFUNC') { i = start; return true; }
        }
        prev = 0;
        continue;
      }
      if (c >= 48 && c <= 57) {
        while (i < n && src.charCodeAt(i) >= 48 && src.charCodeAt(i) <= 57) i++;
        if (src.charCodeAt(i) === 46) {
          i++;
          while (i < n && src.charCodeAt(i) >= 48 && src.charCodeAt(i) <= 57) i++;
        }
        prev = 0;
        continue;
      }
      if (c === 34) { string(false); prev = 0; continue; }
      if (c === 39) {
        i++;
        while (i < n && src.charCodeAt(i) !== 39 && src.charCodeAt(i) !== 10) i++;
        if (src.charCodeAt(i) === 39) i++;
        prev = 0;
        continue;
      }
      if (c === 38) {
        i++;
        while (i < n && isIdentPart(src.charCodeAt(i))) i++;
        prev = 0;
        continue;
      }
      const c2 = src.charCodeAt(i + 1);
      if ((c === 60 && (c2 === 61 || c2 === 62)) || (c === 62 && c2 === 61)) { i += 2; prev = 0; continue; }
      prev = c;
      i++;
    }
    return false;
  }

  return { next, skipToMethodEnd, reset(at, atLine) { i = at; line = atLine; } };
}

export function tokenize(src) {
  const lex = createLexer(src);
  const tokens = [];
  for (;;) {
    const t = lex.next();
    tokens.push(t);
    if (t.type === 'eof') return tokens;
  }
}

class ParseError extends Error {
  constructor(message, token) { super(message + ' at line ' + token.line); this.token = token; }
}

// The compilation directives and the extension's annotations (8.3.27), with the reactions to a
// failed method extension of 8.5.4 (shlang «Аннотации»).
const ANNOTATIONS = new Set(['наклиенте', 'atclient', 'насервере', 'atserver', 'насерверебезконтекста', 'atservernocontext',
  'наклиентенасерверебезконтекста', 'atclientatservernocontext', 'наклиентенасервере', 'atclientatserver',
  'перед', 'before', 'после', 'after', 'вместо', 'around', 'изменениеиконтроль', 'changeandvalidate',
  'приошибкерасширенияметоданепредупреждать', 'onmethodextensionerrordontwarn',
  'приошибкерасширенияметодазапрещатьизменениемодуля', 'onmethodextensionerrorprohibitmodifymodule',
  'приошибкерасширенияметодазапрещатьприменениерасширения', 'onmethodextensionerrorprohibitapplyextension']);

const BLOCK_END = new Set(['ENDPROC', 'ENDFUNC', 'ELSIF', 'ELSE', 'ENDIF', 'ENDDO', 'EXCEPT', 'ENDTRY']);

// Procedures of the global context (8.3.27, the syntax helper; each the
// server knows checked in 1C): one called in an expression is a compile error.
export const GLOBAL_PROCEDURES = new Set([
  'ВыгрузитьЖурналРегистрации', 'ВызватьПаузу', 'ВыполнитьОбработкуЗаданий', 'ВыполнитьПроверкуПравДоступа', 'ЗаблокироватьДанныеДляРедактирования',
  'ЗаблокироватьРаботуПользователя', 'ЗавершитьРаботуСистемы', 'ЗагрузитьВнешнююКомпоненту', 'ЗакрытьСправку', 'ЗаписатьJSON', 'ЗаписатьXML',
  'ЗаписьЖурналаРегистрации', 'ЗаполнитьЗначенияСвойств', 'ЗапуститьПриложение', 'ЗапуститьСистему', 'ЗафиксироватьТранзакцию',
  'ЗначениеВДанныеФормы', 'ИнициализироватьПредопределенныеДанные', 'КомандаСистемы', 'КопироватьФайл', 'НачатьЗапросРазрешенияПользователя',
  'НачатьЗапускПриложения', 'НачатьКопированиеФайла', 'НачатьПеремещениеФайла', 'НачатьПодключениеВнешнейКомпоненты',
  'НачатьПодключениеРасширенияРаботыСКриптографией', 'НачатьПоискФайлов', 'НачатьПолучениеКаталогаБиблиотекиМобильногоУстройства',
  'НачатьПолучениеКаталогаВременныхФайлов', 'НачатьПолучениеКаталогаДокументов', 'НачатьПолучениеРабочегоКаталогаДанныхПользователя',
  'НачатьПолучениеФайлаССервера', 'НачатьПолучениеФайлов', 'НачатьПолучениеФайловССервера', 'НачатьПомещениеФайла', 'НачатьПомещениеФайлаНаСервер',
  'НачатьПомещениеФайлов', 'НачатьПомещениеФайловНаСервер', 'НачатьСозданиеДвоичныхДанныхИзФайла', 'НачатьСозданиеКаталога', 'НачатьТранзакцию',
  'НачатьУдалениеФайлов', 'НачатьУстановкуВнешнейКомпоненты', 'НачатьУстановкуРасширенияПолученияИнформацииОКомпьютере',
  'НачатьУстановкуРасширенияРаботыСКриптографией', 'НачатьУстановкуРасширенияРаботыСФайлами', 'ОбновитьИнтерфейс', 'ОбновитьНумерациюОбъектов',
  'ОбновитьПовторноИспользуемыеЗначения', 'ОбработкаПрерыванияПользователя', 'ОбъединитьФайлы', 'Оповестить', 'ОповеститьОбИзменении',
  'ОтключитьОбработчикЗапросаНастроекКлиентаЛицензирования', 'ОтключитьОбработчикОжидания', 'ОтключитьОбработчикОповещения', 'ОткрытьЗначение',
  'ОтменитьТранзакцию', 'ОчиститьЖурналРегистрации', 'ОчиститьНастройкиПользователя', 'ОчиститьСообщения', 'ПерейтиПоНавигационнойСсылке',
  'ПереместитьФайл', 'ПодключитьОбработчикЗапросаНастроекКлиентаЛицензирования', 'ПодключитьОбработчикОжидания', 'ПодключитьОбработчикОповещения',
  'ПоказатьВводЗначения', 'ПоказатьВводОценкиПриложения', 'ПоказатьВводСтроки', 'ПоказатьВводЧисла', 'ПоказатьЗначение',
  'ПоказатьИнформациюОбОшибке', 'ПоказатьНаКарте', 'ПоказатьОповещениеПользователя', 'ПоказатьПредупреждение', 'Предупреждение',
  'ПрекратитьРаботуСистемы', 'РазблокироватьДанныеДляРедактирования', 'РазорватьСоединениеСВнешнимИсточникомДанных', 'Сигнал',
  'СкопироватьЖурналРегистрации', 'СоздатьКаталог', 'СократитьЖурналРегистрации', 'Сообщить', 'Состояние', 'СохранитьЗначение',
  'СохранитьНастройкиПользователя', 'УдалитьДанныеИнформационнойБазы', 'УдалитьИзВременногоХранилища', 'УдалитьОбъекты', 'УдалитьФайлы',
  'УстановитьБезопасныйРежим', 'УстановитьБезопасныйРежимРазделенияДанных', 'УстановитьБлокировкуСеансов', 'УстановитьВнешнююКомпоненту',
  'УстановитьВремяЗавершенияСеансаПриБездействии', 'УстановитьВремяЗавершенияСпящегоСеанса', 'УстановитьВремяЗасыпанияПассивногоСеанса',
  'УстановитьВремяОжиданияБлокировкиДанных', 'УстановитьВремяПредупрежденияОЗавершенииСеансаПриБездействии',
  'УстановитьДействиеПриНесоответствииПаролейПользователейТребованиямПриАутентификации', 'УстановитьЗапретЗасыпанияКомпьютера',
  'УстановитьИспользованиеДополнительныхИндексов', 'УстановитьИспользованиеЖурналаРегистрации', 'УстановитьИспользованиеСобытияЖурналаРегистрации',
  'УстановитьИспользуемыйСервер', 'УстановитьКоличествоЗаданийПересчетаИтогов', 'УстановитьМаксимальныйСрокДействияПаролейПользователей',
  'УстановитьМинимальнуюДлинуПаролейПользователей', 'УстановитьМинимальныйСрокДействияПаролейПользователей', 'УстановитьМонопольныйРежим',
  'УстановитьНастройкиКлиентаЛицензирования', 'УстановитьНачалоСтолетияИнформационнойБазы',
  'УстановитьОбновлениеПредопределенныхДанныхИнформационнойБазы', 'УстановитьОграничениеПовторенияПаролейПользователейСредиПоследних',
  'УстановитьОтключениеБезопасногоРежима', 'УстановитьОтключениеЗащитыОтОпасныхДействий', 'УстановитьПараметрыФункциональныхОпцийИнтерфейса',
  'УстановитьПериодРазделенияХраненияДанныхЖурналаРегистрации', 'УстановитьПреимущественноеИспользованиеОсновногоСервера',
  'УстановитьПривилегированныйРежим', 'УстановитьПроверкуРаскрытияПаролейПользователей', 'УстановитьПроверкуСложностиПаролейПользователей',
  'УстановитьРасширениеРаботыСКриптографией', 'УстановитьРасширениеРаботыСФайлами', 'УстановитьРегиональныеНастройкиИнформационнойБазы',
  'УстановитьСоединениеСВнешнимИсточникомДанных', 'УстановитьСоответствиеОбъектаИРеквизитаФормы', 'УстановитьСоответствиеОбъектаИФормы',
  'УстановитьСоставСтандартногоИнтерфейсаOData', 'УстановитьСпособПроверкиПодписиМобильногоКлиента',
  'УстановитьСрокПредупрежденияОбИстеченииСрокаДействияПаролейПользователей', 'УстановитьТипАлгоритмаХешированияПаролейПользователей',
  'УстановитьЧасовойПоясИнформационнойБазы', 'УстановитьЧасовойПоясСеанса',
].map((x) => x.toLowerCase()));

// What 1C's compiler expects where an expression ends (checked in 1C 8.3.27).
const UNRECOGNIZED = 'Неопознанный оператор';
const EXPECTS = { ')': "Ожидается символ ')'", ']': "Ожидается символ ']'", ',': "Ожидается символ ','",
  THEN: "Ожидается ключевое слово 'Тогда' ('Then')", DO: "Ожидается ключевое слово 'Цикл' ('Do')", TO: "Ожидается ключевое слово 'По' ('To')" };

// options.context: server | client; options.lazy (default true): a method's
// body is parsed when first read (method.body), so the methods a module has
// but nobody runs cost a scan for their end only. A body that fails to parse
// then reads as empty and lands in module.errors.
// A number of the code: a fraction keeps its digits exactly (decimal d / 10^s,
// bsl-builtins.mjs), 0.333333333333333333333333333 is not the nearest double.
function numberLiteral(t) {
  const raw = t.raw || '';
  const dot = raw.indexOf('.');
  if (dot < 0) return Number.isSafeInteger(t.value) || !/^\d+$/.test(raw) ? { k: 'num', v: t.value } : { k: 'num', v: t.value, d: BigInt(raw), s: 0 };
  const frac = raw.slice(dot + 1).replace(/0+$/, '');
  if (!frac) return { k: 'num', v: t.value };
  return { k: 'num', v: t.value, d: BigInt(raw.slice(0, dot) + frac), s: frac.length };
}

export function parseModule(source, name = '', options = {}) {
  const src = preprocess(source.replace(/^﻿/, '').replace(/\r\n?/g, '\n'), options.context || 'server');
  const errors = [];
  const module = { name, source: src, vars: [], methods: new Map(), body: [], errors };
  const lazy = options.lazy !== false;
  createParser(src, module, 0, 1, lazy).parseModuleText();
  // The bodies parsed already (all of them without lazy) are checked once every method is known.
  const checked = lazy ? [] : [...module.methods.values()];
  for (const method of checked) {
    const message = procedureCalled(module, method.body);
    if (message) { errors.push({ line: method.line, message }); method.body = []; }
  }
  const message = procedureCalled(module, module.body);
  if (message) { errors.push({ line: (module.body[0] && module.body[0].line) || 1, message }); module.body = []; }
  return module;
}

// A procedure called in an expression (call.statement: a statement of its own; call.awaited: under Ждать) — of the module itself or of the global
// context — is a compile error of 1C (an asynchronous one gives an Обещание):
// its message, or null.
function procedureCalled(module, body) {
  let found = null;
  const walk = (node) => {
    if (found || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const x of node) walk(x); return; }
    if (node.t === 'call' && !node.statement && !node.awaited && node.callee.t === 'id') {
      const method = module.methods.get(node.callee.lname);
      if (method ? !method.isFunc && !method.isAsync : GLOBAL_PROCEDURES.has(node.callee.lname)) {
        found = new ParseError('Обращение к процедуре как к функции (' + node.callee.name + ')', node).message;
        return;
      }
    }
    for (const [key, value] of Object.entries(node)) if (key !== 'module' && value && typeof value === 'object') walk(value);
  };
  walk(body);
  return found;
}

function createParser(src, module, from, line0, lazy) {
  const errors = module.errors;
  const lex = createLexer(src, from, line0);
  const tokens = [];
  let ended = false;
  let p = 0;

  const peek = (o = 0) => {
    const k = p + o;
    while (k >= tokens.length && !ended) {
      const t = lex.next();
      tokens.push(t);
      if (t.type === 'eof') ended = true;
    }
    return tokens[k < tokens.length ? k : tokens.length - 1];
  };
  const next = () => { const t = peek(); p++; return t; };
  const isKw = (kw, o = 0) => { const t = peek(o); return t.type === 'kw' && t.kw === kw; };
  const isOp = (op, o = 0) => { const t = peek(o); return t.type === 'op' && t.text === op; };
  const expectKw = (kw) => { if (!isKw(kw)) throw new ParseError('expected ' + kw, peek()); return next(); };
  const expectOp = (op) => { if (!isOp(op)) throw new ParseError("expected '" + op + "'", peek()); return next(); };
  const expectName = () => {
    const t = peek();
    if (t.type === 'id' || t.type === 'kw') { p++; return t.text; }
    throw new ParseError('expected identifier', t);
  };
  const atBlockEnd = () => { const t = peek(); return t.type === 'eof' || (t.type === 'kw' && BLOCK_END.has(t.kw)); };
  // The message 1C gives where the expression being parsed has to end (see EXPECTS).
  let want = UNRECOGNIZED;
  const within = (expects, fn) => { const was = want; want = EXPECTS[expects]; try { return fn(); } finally { want = was; } };
  const mark = (node, startTok) => { node.s = startTok.s; node.en = tokens[Math.min(p, tokens.length) - 1].e; node.line = startTok.line; return node; };

  function parseExpr() { return parseOr(); }
  function parseOr() {
    const st = peek();
    let l = parseAnd();
    while (isKw('OR')) { next(); const r = parseAnd(); l = mark({ t: 'bin', op: 'or', l, r }, st); }
    return l;
  }
  function parseAnd() {
    const st = peek();
    let l = parseNot();
    while (isKw('AND')) { next(); const r = parseNot(); l = mark({ t: 'bin', op: 'and', l, r }, st); }
    return l;
  }
  function parseNot() {
    const st = peek();
    if (isKw('NOT')) { next(); const e = parseNot(); return mark({ t: 'un', op: 'not', e }, st); }
    return parseCmp();
  }
  function parseCmp() {
    const st = peek();
    let l = parseAdd();
    for (;;) {
      const t = peek();
      if (t.type === 'op' && (t.text === '=' || t.text === '<>' || t.text === '<' || t.text === '>' || t.text === '<=' || t.text === '>=')) {
        next();
        const r = parseAdd();
        l = mark({ t: 'bin', op: t.text, l, r }, st);
      } else return l;
    }
  }
  function parseAdd() {
    const st = peek();
    let l = parseMul();
    while (isOp('+') || isOp('-')) { const op = next().text; const r = parseMul(); l = mark({ t: 'bin', op, l, r }, st); }
    return l;
  }
  function parseMul() {
    const st = peek();
    let l = parseUnary();
    while (isOp('*') || isOp('/') || isOp('%')) { const op = next().text; const r = parseUnary(); l = mark({ t: 'bin', op, l, r }, st); }
    return l;
  }
  function parseUnary() {
    const st = peek();
    if (isOp('-') || isOp('+')) { const op = next().text; const e = parseUnary(); return mark({ t: 'un', op, e }, st); }
    return parsePostfix();
  }
  function parseArgs() {
    expectOp('(');
    const args = [];
    if (isOp(')')) { next(); return args; }
    for (;;) {
      if (isOp(',') || isOp(')')) args.push(null);
      else args.push(within(')', parseExpr));
      if (isOp(',')) { next(); continue; }
      expectOp(')');
      return args;
    }
  }
  // 1C takes a member or an index of a name, a call's result, a member or an
  // index only, a call of a name or a member only: Новый Структура().Количество(),
  // (А).Б, "абв".Длина, Ф()() are compile errors where the expression ends.
  const CHAINED = new Set(['id', 'member', 'index', 'call', 'tern']);
  function parsePostfix() {
    const st = peek();
    let e = parsePrimary();
    for (;;) {
      if ((isOp('.') || isOp('[')) && !CHAINED.has(e.t)) throw new ParseError(want, peek());
      if (isOp('(') && e.t !== 'id' && e.t !== 'member') throw new ParseError(want, peek());
      if (isOp('.')) {
        next();
        const name = expectName();
        e = mark({ t: 'member', obj: e, name, lname: name.toLowerCase() }, st);
      } else if (isOp('[')) {
        next();
        const index = within(']', parseExpr);
        expectOp(']');
        e = mark({ t: 'index', obj: e, index }, st);
      } else if (isOp('(')) {
        const args = parseArgs();
        e = mark({ t: 'call', callee: e, args }, st);
      } else return e;
    }
  }
  function parsePrimary() {
    const t = peek();
    if (t.type === 'num') { next(); return mark({ t: 'lit', v: numberLiteral(t) }, t); }
    if (t.type === 'str') {
      next();
      let value = t.value;
      while (peek().type === 'str') value += '\n' + next().value;
      return mark({ t: 'lit', v: { k: 'str', v: value } }, t);
    }
    if (t.type === 'date') { next(); return mark({ t: 'lit', v: { k: 'date', v: t.value } }, t); }
    if (t.type === 'id') { next(); return mark({ t: 'id', name: t.text, lname: t.text.toLowerCase() }, t); }
    if (t.type === 'kw') {
      if (t.kw === 'TRUE') { next(); return mark({ t: 'lit', v: { k: 'bool', v: true } }, t); }
      if (t.kw === 'FALSE') { next(); return mark({ t: 'lit', v: { k: 'bool', v: false } }, t); }
      if (t.kw === 'UNDEF') { next(); return mark({ t: 'lit', v: { k: 'undef' } }, t); }
      if (t.kw === 'NULL') { next(); return mark({ t: 'lit', v: { k: 'null' } }, t); }
      if (t.kw === 'NEW') {
        next();
        if (peek().type === 'id' || (peek().type === 'kw' && !isOp('(', 0))) {
          const typeName = expectName();
          // Новый Массив.Количество(): 1C reads a type of that name.
          if (isOp('.')) {
            let dotted = typeName;
            while (isOp('.')) { next(); dotted += '.' + expectName(); }
            throw new ParseError('Тип не определен (' + dotted + ')', t);
          }
          const args = isOp('(') ? parseArgs() : [];
          return mark({ t: 'new', typeName, ltype: typeName.toLowerCase(), args }, t);
        }
        const args = parseArgs();
        return mark({ t: 'newdyn', args }, t);
      }
      if (t.kw === 'AWAIT') { next(); const e = parseUnary(); if (e.t === 'call') e.awaited = true; return mark({ t: 'await', e }, t); }
    }
    if (t.type === 'op' && t.text === '(') {
      next();
      const e = within(')', parseExpr);
      expectOp(')');
      return mark({ t: 'paren', e }, t);
    }
    if (t.type === 'op' && t.text === '?') {
      next();
      expectOp('(');
      const c = within(',', parseExpr); expectOp(',');
      const a = within(',', parseExpr); expectOp(',');
      const b = within(')', parseExpr); expectOp(')');
      return mark({ t: 'tern', c, a, b }, t);
    }
    throw new ParseError('unexpected token ' + (t.text || t.type), t);
  }

  function parseBlock() {
    const body = [];
    while (!atBlockEnd()) {
      if (isOp(';')) { next(); continue; }
      const st = parseStatement();
      if (st) body.push(st);
    }
    return body;
  }
  function endStatement() { if (isOp(';')) next(); else if (!atBlockEnd()) throw new ParseError("expected ';'", peek()); }

  function parseStatement() {
    const t = peek();
    if (t.type === 'kw') {
      switch (t.kw) {
        case 'IF': {
          next();
          const branches = [];
          let cond = within('THEN', parseExpr); expectKw('THEN');
          branches.push({ cond, body: parseBlock() });
          while (isKw('ELSIF')) { next(); cond = within('THEN', parseExpr); expectKw('THEN'); branches.push({ cond, body: parseBlock() }); }
          let elseBody = null;
          if (isKw('ELSE')) { next(); elseBody = parseBlock(); }
          expectKw('ENDIF');
          const node = mark({ t: 'if', branches, elseBody }, t);
          endStatement();
          return node;
        }
        case 'FOR': {
          next();
          let node;
          if (isKw('EACH')) {
            next();
            const v = expectName(); expectKw('IN');
            const coll = within('DO', parseExpr); expectKw('DO');
            const body = parseBlock(); expectKw('ENDDO');
            node = mark({ t: 'foreach', var: v, lvar: v.toLowerCase(), coll, body }, t);
          } else {
            const v = expectName(); expectOp('=');
            const from = within('TO', parseExpr); expectKw('TO');
            const to = within('DO', parseExpr); expectKw('DO');
            const body = parseBlock(); expectKw('ENDDO');
            node = mark({ t: 'for', var: v, lvar: v.toLowerCase(), from, to, body }, t);
          }
          endStatement();
          return node;
        }
        case 'WHILE': {
          next();
          const cond = within('DO', parseExpr); expectKw('DO');
          const body = parseBlock(); expectKw('ENDDO');
          const node = mark({ t: 'while', cond, body }, t);
          endStatement();
          return node;
        }
        case 'TRY': {
          next();
          const body = parseBlock(); expectKw('EXCEPT');
          const except = parseBlock(); expectKw('ENDTRY');
          const node = mark({ t: 'try', body, except }, t);
          endStatement();
          return node;
        }
        case 'RETURN': {
          next();
          const value = (isOp(';') || atBlockEnd()) ? null : parseExpr();
          const node = mark({ t: 'return', value }, t);
          endStatement();
          return node;
        }
        case 'BREAK': case 'CONTINUE': {
          next();
          const node = mark({ t: t.kw === 'BREAK' ? 'break' : 'continue' }, t);
          endStatement();
          return node;
        }
        case 'RAISE': {
          next();
          let args = [];
          if (isOp('(')) args = parseArgs();
          else if (!isOp(';') && !atBlockEnd()) args = [parseExpr()];
          const node = mark({ t: 'raise', args }, t);
          endStatement();
          return node;
        }
        case 'VAR': {
          next();
          const names = [expectName()];
          let exported = false;
          if (isKw('EXPORT')) { next(); exported = true; }
          while (isOp(',')) { next(); names.push(expectName()); if (isKw('EXPORT')) { next(); exported = true; } }
          const node = mark({ t: 'var', names }, t);
          if (exported) node.exported = true;
          endStatement();
          return node;
        }
        case 'GOTO': {
          next(); expectOp('~');
          const label = expectName();
          const node = mark({ t: 'goto', label, llabel: label.toLowerCase() }, t);
          endStatement();
          return node;
        }
        case 'ADDHANDLER': case 'REMOVEHANDLER': {
          next();
          const a = parseExpr(); expectOp(','); const b = parseExpr();
          const node = mark({ t: 'handler', a, b }, t);
          endStatement();
          return node;
        }
        case 'AWAIT': break; // expression statement
        default:
          if (!['NEW', 'TRUE', 'FALSE', 'UNDEF', 'NULL'].includes(t.kw)) throw new ParseError('unexpected ' + t.text, t);
      }
    }
    if (t.type === 'op' && t.text === '~') { // label
      next();
      const name = expectName();
      expectOp(':');
      return mark({ t: 'label', name, lname: name.toLowerCase() }, t);
    }
    if (t.type === 'id' && /^(выполнить|execute)$/i.test(t.text)) {
      const n1 = peek(1);
      if (!(n1.type === 'op' && (n1.text === '(' || n1.text === '=' || n1.text === '.'))) {
        next();
        const e = parseExpr();
        const node = mark({ t: 'execute', e }, t);
        endStatement();
        return node;
      }
    }
    const target = parsePostfixOrAwait();
    if (isOp('=')) {
      // Only a variable, a property or an element takes a value: 1 = А; Ф() = 1; are not statements.
      if (target.t !== 'id' && target.t !== 'member' && target.t !== 'index') throw new ParseError(UNRECOGNIZED, t);
      next();
      const value = parseExpr();
      const node = mark({ t: 'assign', target, value }, t);
      endStatement();
      return node;
    }
    // A statement is an assignment or a call (А; А.Б; Новый Массив(); are not).
    if (target.t === 'call') target.statement = true;
    else if (target.t !== 'await') throw new ParseError(UNRECOGNIZED, isOp(';') || atBlockEnd() ? peek() : t);
    const node = mark({ t: 'expr', e: target }, t);
    endStatement();
    return node;
  }
  function parsePostfixOrAwait() {
    if (isKw('AWAIT')) { const st = next(); const e = parsePostfix(); if (e.t === 'call') e.awaited = true; return mark({ t: 'await', e }, st); }
    return parsePostfix();
  }

  function parseAnnotations() {
    const list = [];
    while (peek().type === 'anno') {
      const a = next();
      const anno = { name: a.text, lname: a.text.toLowerCase(), args: [] };
      if (!ANNOTATIONS.has(anno.lname)) errors.push({ line: a.line, message: 'Неизвестная директива компиляции (&' + a.text + ')' });
      if (isOp('(')) {
        next();
        while (!isOp(')') && peek().type !== 'eof') {
          const v = next();
          if (v.type === 'str') anno.args.push(v.value);
        }
        if (isOp(')')) next();
      }
      list.push(anno);
    }
    return list;
  }

  function skipToMethodEnd() {
    while (peek().type !== 'eof' && !isKw('ENDPROC') && !isKw('ENDFUNC')) p++;
    if (peek().type !== 'eof') p++;
  }

  function parseMethod(annotations) {
    const st = peek();
    let isAsync = false;
    if (isKw('ASYNC')) { next(); isAsync = true; }
    const isFunc = isKw('FUNC');
    next();
    const name = expectName();
    const method = { name, lname: name.toLowerCase(), isFunc, isAsync, params: [], exported: false, annotations, body: [], line: st.line, module };
    expectOp('(');
    while (!isOp(')')) {
      let byVal = false;
      if (isKw('VAL')) { next(); byVal = true; }
      const pname = expectName();
      let def = null;
      if (isOp('=')) { next(); def = parseUnary(); }
      method.params.push({ name: pname, lname: pname.toLowerCase(), byVal, def });
      if (isOp(',')) next(); else break;
    }
    expectOp(')');
    if (isKw('EXPORT')) { next(); method.exported = true; }
    if (lazy) {
      // Only the end is found now; the lexer goes back to the first body token.
      const first = peek();
      tokens.length = p;
      ended = false;
      lex.reset(first.s, first.line);
      if (!lex.skipToMethodEnd()) throw new ParseError('expected end of method', peek());
      const end = next();
      method.endLine = end.line;
      endOfKind(method, end);
      deferBody(method, first.s, first.line, end.s);
      return method;
    }
    method.body = parseBlock();
    if (!isKw('ENDPROC') && !isKw('ENDFUNC')) throw new ParseError('expected end of method', peek());
    endOfKind(method, next());
    method.endLine = tokens[p - 1].line;
    return method;
  }

  // Функция ... КонецПроцедуры: 1C expects the end of the method's own kind, at the end's line.
  function endOfKind(method, end) {
    const want = method.isFunc ? 'ENDFUNC' : 'ENDPROC';
    if (end.kw !== want) errors.push({ line: end.line, message: new ParseError('expected ' + want, end).message });
  }

  function deferBody(method, at, atLine, end) {
    Object.defineProperty(method, 'body', {
      configurable: true,
      enumerable: true,
      get() {
        const body = createParser(src, module, at, atLine, false).methodBody(end, method.line);
        method.parseError = module.errors.find((e) => e.line === method.line) || null;
        Object.defineProperty(method, 'body', { value: body, writable: true, configurable: true, enumerable: true });
        return body;
      },
      set(value) { Object.defineProperty(method, 'body', { value, writable: true, configurable: true, enumerable: true }); },
    });
  }

  // A deferred body: the block that ends with the end keyword at offset `end`.
  function methodBody(end, line) {
    try {
      const body = parseBlock();
      const t = peek();
      if (t.type === 'kw' && (t.kw === 'ENDPROC' || t.kw === 'ENDFUNC') && t.s === end) {
        const message = procedureCalled(module, body);
        if (message) { errors.push({ line, message }); return []; }
        return body;
      }
      throw new ParseError('expected end of method', t);
    } catch (err) {
      errors.push({ line, message: err.message });
      return [];
    }
  }

  function parseModuleText() {
    while (peek().type !== 'eof') {
      if (isOp(';')) { next(); continue; }
      const startP = p;
      const annotations = parseAnnotations();
      if (isKw('PROC') || isKw('FUNC') || (isKw('ASYNC') && (isKw('PROC', 1) || isKw('FUNC', 1)))) {
        const st = peek();
        try {
          const method = parseMethod(annotations);
          // Extension interceptors may share a name pattern; keep the first definition.
          if (!module.methods.has(method.lname)) module.methods.set(method.lname, method);
          else module.methods.set(method.lname + '#' + method.line, method);
        } catch (err) {
          errors.push({ line: st.line, message: err.message });
          p = startP;
          parseAnnotations();
          skipToMethodEnd();
        }
        continue;
      }
      try {
        if (isKw('VAR')) {
          next();
          // Перем А Экспорт, Б, В Экспорт; — Экспорт belongs to each name.
          const vars = [];
          const at = tokens[p - 1];
          do {
            if (vars.length) next();
            const name = expectName();
            const exported = isKw('EXPORT');
            if (exported) next();
            vars.push({ name, lname: name.toLowerCase(), exported, line: at.line, afterMethods: module.methods.size > 0 || module.body.length > 0 });
          } while (isOp(','));
          if (isOp(';')) next();
          module.vars.push(...vars);
          continue;
        }
        const st = parseStatement();
        if (st) module.body.push(st);
      } catch (err) {
        errors.push({ line: peek().line, message: err.message });
        // On to the next statement, but not past a method that follows.
        if (p === startP) p++;
        while (peek().type !== 'eof' && !isOp(';') && !isKw('PROC') && !isKw('FUNC') && !isKw('ASYNC') && peek().type !== 'anno') p++;
        if (isOp(';')) p++;
      }
    }
  }

  return { parseModuleText, methodBody };
}

// The source text of an expression on one line, comments dropped (not a //
// inside a string literal); kept per node, the analysis asks for it often.
const exprTexts = new WeakMap();
export function exprText(module, node) {
  if (!node || node.s == null) return '';
  let text = exprTexts.get(node);
  if (text === undefined) {
    text = module.source.slice(node.s, node.en).replace(/"(?:[^"]|"")*"|\/\/[^\n]*/g, (m) => (m[0] === '"' ? m : '')).replace(/\s+/g, ' ').trim();
    exprTexts.set(node, text);
  }
  return text;
}
