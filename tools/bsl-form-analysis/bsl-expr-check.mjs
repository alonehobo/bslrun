// The text of Вычислить as 1C compiles it: the first error of an expression with its place, or null.
// The analyzer's own parser forgives much (a text being typed in the editor); the platform nothing.

const EC_WORDS = new Set(('если if тогда then иначеесли elsif иначе else конецесли endif для for каждого each из in по to пока while цикл do конеццикла enddo '
  + 'процедура procedure функция function конецпроцедуры endprocedure конецфункции endfunction перем var возврат return продолжить continue прервать break '
  + 'и and или or не not попытка try исключение except вызватьисключение raise конецпопытки endtry новый new выполнить execute знач val экспорт export').split(' '));
const EC_BINARY = new Set(['+', '-', '*', '/', '%', '=', '<>', '<', '>', '<=', '>=', 'и', 'and', 'или', 'or']);

class ExprError extends Error {}

function ecTokens(text) {
  const out = [];
  let i = 0, line = 1, start = 0;
  const fail = (at, message) => { const e = new ExprError(message); e.at = at; throw e; };
  const at = (k) => ({ line, col: k - start + 1 });
  while (i < text.length) {
    const c = text[i];
    if (c === '\n') { i++; line++; start = i; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; continue; }
    const from = at(i);
    if (c === '"') {
      let k = i + 1;
      while (k < text.length && (text[k] !== '"' || text[k + 1] === '"')) {
        if (text[k] === '"') k++;
        else if (text[k] === '\n') { line++; start = k + 1; }
        k++;
      }
      if (k >= text.length) return { out, broken: { at: at(k), message: "Пропущен символ '\"' (двойная кавычка)" } };
      i = k + 1;
      out.push({ t: 'lit', string: true, from, to: at(i) });
      continue;
    }
    if (c === "'") {
      const k = text.indexOf("'", i + 1), digits = k < 0 ? '' : text.slice(i + 1, k).replace(/\D/g, '');
      if (k < 0 || !/^(\d{8}|\d{12}|\d{14})$/.test(digits)) fail(from, 'Неправильная константа типа Дата');
      i = k + 1;
      out.push({ t: 'lit', from, to: at(i) });
      continue;
    }
    if (/\d/.test(c)) {
      const m = /^\d+(\.\d*)?/.exec(text.slice(i));
      if (/[\p{L}_]/u.test(text[i + m[0].length] || '')) fail(from, 'Неправильная константа типа Число');
      i += m[0].length;
      out.push({ t: 'lit', from, to: at(i) });
      continue;
    }
    const m = /^[\p{L}_][\p{L}\d_]*/u.exec(text.slice(i));
    if (m) { i += m[0].length; out.push({ t: 'id', v: m[0].toLowerCase(), from, to: at(i) }); continue; }
    const two = text.slice(i, i + 2), op = ['<>', '<=', '>='].includes(two) ? two : c;
    i += op.length;
    out.push({ t: 'op', v: op, from, to: at(i) });
  }
  return { out };
}

/** The error 1C compiles the expression with: { line, col, message }, or null when it is a right one. */
export function expressionError(text) {
  let list, broken, i = 0;
  const failed = (e) => ({ line: e.at.line, col: e.at.col, message: e.message });
  try { ({ out: list, broken } = ecTokens(text)); } catch (e) { if (e instanceof ExprError) return failed(e); throw e; }
  const fail = (message, at) => { const e = new ExprError(message); e.at = at; throw e; };
  // Where a missing symbol is: right after what is before it.
  const after = () => (i ? list[i - 1].to : { line: 1, col: 1 });
  const is = (v) => list[i] && list[i].t !== 'lit' && list[i].v === v;
  const need = (v) => { if (!is(v)) fail("Ожидается символ '" + v + "'", after()); i++; };
  const name = () => { if (!list[i] || list[i].t !== 'id') fail('Ожидается идентификатор', after()); i++; };
  const args = () => {
    need('(');
    if (is(')')) { i++; return; }
    while (true) {
      if (is(',')) { i++; if (is(')')) fail('Ожидается выражение', after()); continue; }
      expr();
      if (is(')')) { i++; return; }
      if (!is(',')) fail("Ожидается символ ')'", after());
      i++;
      if (is(')')) fail('Ожидается выражение', after());
    }
  };
  const operand = (first) => {
    const wrong = () => fail(first ? 'Ожидается выражение' : 'Ошибка в выражении', after());
    if (is('не') || is('not')) { i++; operand(false); return; }
    if (is('-') || is('+')) { i++; if (is('-') || is('+')) fail('Ожидается выражение', after()); operand(false); return; }
    const t = list[i];
    if (!t) wrong();
    if (t.t === 'lit') { i++; while (t.string && list[i] && list[i].string) i++; return; }
    if (is('?')) { i++; need('('); expr(); need(','); expr(); need(','); expr(); need(')'); }
    else if (is('(')) { i++; expr(); need(')'); }
    else if (is('новый') || is('new')) { i++; if (is('(')) args(); else { name(); if (is('(')) args(); } return; }
    else if (t.t !== 'id' || EC_WORDS.has(t.v)) wrong();
    else { i++; if (is('(')) args(); }
    while (true) {
      if (is('.')) { i++; name(); if (is('(')) args(); }
      else if (is('[')) { i++; expr(); need(']'); }
      else return;
    }
  };
  function expr() {
    operand(true);
    while (list[i] && list[i].t !== 'lit' && EC_BINARY.has(list[i].v)) { i++; operand(false); }
  }
  try {
    expr();
    if (i < list.length) fail('Ошибка в выражении', after());
  } catch (e) {
    if (!(e instanceof ExprError)) throw e;
    return failed(broken || e);
  }
  return broken ? failed(broken) : null;
}
