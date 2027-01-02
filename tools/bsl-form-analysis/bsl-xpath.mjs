// XPath 1.0 over any tree of nodes, with the refusals and the numbers of 1C (bsl-dom.1c.json). A node has kind
// (doc, el, attr, text, cdata, comment, pi), name, local, prefix, ns; what may change is asked of the tree:
//   kids(n), attrs(n) — lists, the declarations of namespaces are attributes of XPATH_XMLNS; parent(n); value(n) — a text.
const XPATH_XMLNS = 'http://www.w3.org/2000/xmlns/';
export class XPathError extends Error {}
// What is not computed here: the axis of namespaces.
export class XPathUnknown extends Error {}
const xpathBad = (text = 'Invalid expression') => { throw new XPathError(text); };

const XPATH_TOKEN = /\s*(?:(\d+(?:\.\d*)?(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?)|("[^"]*"|'[^']*')|(\.\.|::|\/\/|!=|<=|>=|[()[\].@,/|+\-=<>*$])|((?:[\p{L}_][\p{L}\p{N}\p{M}_.\-·]*:)?(?:[\p{L}_][\p{L}\p{N}\p{M}_.\-·]*|\*(?=\s|[^\s]|$))))/uy;
function xpathTokens(s) {
  const out = [];
  let at = 0;
  const end = s.trimEnd().length;
  while (at < end) {
    XPATH_TOKEN.lastIndex = at;
    const m = XPATH_TOKEN.exec(s);
    if (!m) xpathBad(/^\s*["']/.test(s.slice(at)) ? 'Unfinished literal' : undefined);
    at = XPATH_TOKEN.lastIndex;
    if (m[1] !== undefined) out.push({ t: 'num', v: Number(m[1]) });
    else if (m[2] !== undefined) out.push({ t: 'str', v: m[2].slice(1, -1) });
    else if (m[3] !== undefined) out.push({ t: m[3] });
    else if (m[4].endsWith(':*')) out.push({ t: 'name', v: m[4] });
    else {
      // «a::b» is an axis, not a name with a prefix.
      out.push({ t: 'name', v: m[4] });
    }
  }
  // After an operand * and the names of operators are operators.
  for (let i = 0; i < out.length; i++) {
    const p = out[i - 1], operand = p && (p.t === 'num' || p.t === 'str' || p.t === ')' || p.t === ']' || p.t === '.' || p.t === '..' || p.t === 'name' || p.t === 'star');
    if (out[i].t === '*') out[i].t = operand ? 'mul' : 'star';
    else if (out[i].t === 'name' && operand && /^(and|or|div|mod)$/.test(out[i].v)) out[i] = { t: out[i].v };
  }
  return out;
}
const XPATH_AXES = new Set(['ancestor', 'ancestor-or-self', 'attribute', 'child', 'descendant', 'descendant-or-self', 'following', 'following-sibling', 'namespace', 'parent', 'preceding', 'preceding-sibling', 'self']);
const XPATH_KINDS = new Set(['node', 'text', 'comment', 'processing-instruction']);

const xpathParsed = new Map();
export function xpathParse(text) {
  const kept = xpathParsed.get(text);
  if (kept) return kept;
  const q = xpathTokens(text);
  let at = 0;
  const is = (...t) => at < q.length && t.includes(q[at].t);
  const take = (t) => (is(t) ? q[at++] : xpathBad());
  const binary = (next, ...ops) => () => { let a = next(); while (is(...ops)) { const op = q[at++].t; a = { op, a, b: next() }; } return a; };
  const step = () => {
    if (is('.')) { at++; return { axis: 'self', test: { kind: 'node' }, if: [] }; }
    if (is('..')) { at++; return { axis: 'parent', test: { kind: 'node' }, if: [] }; }
    let axis = 'child';
    if (is('@')) { at++; axis = 'attribute'; } else if (is('name') && q[at + 1] && q[at + 1].t === '::') { axis = q[at].v; if (!XPATH_AXES.has(axis)) xpathBad(); at += 2; }
    let test;
    if (is('star')) { at++; test = { name: '*' }; } else {
      const name = take('name').v;
      if (is('(')) {
        if (!XPATH_KINDS.has(name)) xpathBad();
        at++;
        test = { kind: name };
        if (is('str') && name === 'processing-instruction') test.target = q[at++].v;
        take(')');
      } else { const i = name.indexOf(':'); test = i < 0 ? { name } : { prefix: name.slice(0, i), name: name.slice(i + 1) }; }
    }
    return { axis, test, if: predicates() };
  };
  const predicates = () => { const out = []; while (is('[')) { at++; out.push(or()); take(']'); } return out; };
  const ALL = () => ({ axis: 'descendant-or-self', test: { kind: 'node' }, if: [] });
  const steps = (out) => { out.push(step()); while (is('/', '//')) { if (q[at++].t === '//') out.push(ALL()); out.push(step()); } return out; };
  const startsStep = () => is('.', '..', '@', 'star', 'name');
  const path = () => {
    if (is('/')) { at++; return { path: startsStep() ? steps([]) : [], root: true }; }
    if (is('//')) { at++; return { path: steps([ALL()]), root: true }; }
    const call = is('name') && q[at + 1] && q[at + 1].t === '(' && !XPATH_KINDS.has(q[at].v);
    if (!call && !is('(', 'num', 'str', '$')) { if (!startsStep()) xpathBad(); return { path: steps([]) }; }
    let from;
    if (is('num')) from = { num: q[at++].v };
    else if (is('str')) from = { str: q[at++].v };
    else if (is('$')) { at++; from = { ref: take('name').v }; } else if (is('(')) { at++; from = or(); take(')'); } else {
      const name = q[at].v, args = [];
      at += 2;
      if (!is(')')) { args.push(or()); while (is(',')) { at++; args.push(or()); } }
      take(')');
      from = { call: name, args };
    }
    const filter = predicates();
    if (filter.length) from = { filter: from, if: filter };
    if (!is('/', '//')) return from;
    const rest = [];
    if (q[at++].t === '//') rest.push(ALL());
    return { path: steps(rest), from };
  };
  const union = binary(path, '|');
  const unary = () => { let n = 0; while (is('-')) { at++; n++; } const a = union(); return n ? { neg: a, twice: n % 2 === 0 } : a; };
  const mul = binary(unary, 'mul', 'div', 'mod'), add = binary(mul, '+', '-'), less = binary(add, '<', '>', '<=', '>='), same = binary(less, '=', '!='), and = binary(same, 'and'), or = binary(and, 'or');
  const ast = or();
  if (at < q.length) xpathBad();
  if (xpathParsed.size > 300) xpathParsed.clear();
  xpathParsed.set(text, ast);
  return ast;
}

// A number as XPath writes it: an integer, 15 digits, 1e-06.
export function xpathNumber(v) {
  if (Number.isNaN(v)) return 'NaN';
  if (!Number.isFinite(v)) return v > 0 ? 'Infinity' : '-Infinity';
  if (Number.isInteger(v) && Math.abs(v) < 2 ** 31) return String(v === 0 ? 0 : v);
  const size = Math.abs(v);
  if (size > 1e9 || size < 1e-5) { const [m, e] = v.toExponential(14).split('e'); return m.replace(/\.?0+$/, '') + 'e' + e[0] + e.slice(1).padStart(2, '0'); }
  const whole = Math.trunc(Math.log10(size)), places = whole > 0 ? 15 - whole - 1 : 15 - whole;
  return v.toFixed(Math.max(0, places)).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}
const xpathToNumber = (t) => (/^\s*-?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?\s*$/.test(t) ? Number(t) : NaN);

export function xpathTools(tree) {
  const order = { of: null };
  const walk = () => {
    const m = new Map();
    const go = (n) => { m.set(n, m.size); if (n.kind === 'el') for (const a of tree.attrs(n)) m.set(a, m.size); for (const c of tree.kids(n)) go(c); };
    return { m, go };
  };
  const rootOf = (n) => { let p; while ((p = tree.parent(n))) n = p; return n; };
  const sorted = (list) => {
    if (list.length < 2) return list;
    if (!order.of || list.some((n) => !order.of.has(n))) { const w = walk(); for (const r of new Set(list.map(rootOf))) w.go(r); order.of = w.m; }
    return [...new Set(list)].sort((a, b) => order.of.get(a) - order.of.get(b));
  };
  const text = (n) => (n.kind === 'el' || n.kind === 'doc' || n.kind === 'frag' ? tree.kids(n).map((c) => (c.kind === 'pi' || c.kind === 'comment' || c.kind === 'dtd' ? '' : text(c))).join('') : tree.value(n));
  const below = (n, out) => { for (const c of tree.kids(n)) { out.push(c); below(c, out); } return out; };
  const beside = (n) => { const p = n.kind === 'attr' ? null : tree.parent(n); return p ? tree.kids(p) : [n]; };
  const above = (n) => { const out = []; for (let p = tree.parent(n); p; p = tree.parent(p)) out.push(p); return out; };
  // The nodes of an axis; of a reverse one the nearest first.
  const axis = (n, name) => {
    switch (name) {
      case 'self': return [n];
      case 'child': return tree.kids(n);
      case 'attribute': return n.kind === 'el' ? tree.attrs(n).filter((a) => a.ns !== XPATH_XMLNS) : [];
      case 'parent': { const p = tree.parent(n); return p ? [p] : []; }
      case 'ancestor': return above(n);
      case 'ancestor-or-self': return [n, ...above(n)];
      case 'descendant': return below(n, []);
      case 'descendant-or-self': return below(n, [n]);
      case 'following-sibling': { const all = beside(n); return all.slice(all.indexOf(n) + 1); }
      case 'preceding-sibling': { const all = beside(n); return all.slice(0, all.indexOf(n)).reverse(); }
      case 'following': return [n, ...above(n)].flatMap((x) => { const all = beside(x); return all.slice(all.indexOf(x) + 1).flatMap((y) => below(y, [y])); });
      case 'preceding': return [n, ...above(n)].flatMap((x) => { const all = beside(x); return all.slice(0, all.indexOf(x)).reverse().flatMap((y) => below(y, [y]).reverse()); });
      default: throw new XPathUnknown();
    }
  };
  const tester = (test, main, ctx) => {
    if (test.kind) return test.kind === 'node' ? () => true : test.kind === 'text' ? (n) => n.kind === 'text' || n.kind === 'cdata' : test.kind === 'comment' ? (n) => n.kind === 'comment' : (n) => n.kind === 'pi' && (test.target === undefined || n.name === test.target);
    const ns = test.prefix ? ctx.space(test.prefix) : '';
    if (ns === undefined || ns === null) xpathBad('Undefined namespace prefix');
    return (n) => n.kind === main && (test.name === '*' ? !test.prefix || n.ns === ns : n.local === test.name && n.ns === ns);
  };
  const kept = (list, predicates, ctx) => {
    for (const p of predicates) { const size = list.length; list = list.filter((n, i) => { const v = value(p, { ...ctx, node: n, pos: i + 1, size }); return typeof v === 'number' ? v === i + 1 : truth(v); }); }
    return list;
  };
  const walkPath = (from, steps, ctx) => {
    for (const s of steps) {
      const test = tester(s.test, s.axis === 'attribute' ? 'attr' : 'el', ctx);
      const next = from.map((n) => kept(axis(n, s.axis).filter(test), s.if, ctx));
      from = next.length === 1 && !/^(ancestor|preceding)/.test(s.axis) ? next[0] : next.every((x) => !x.length) ? [] : sorted(next.flat());
    }
    return from;
  };
  const str = (v) => (Array.isArray(v) ? (v.length ? text(v[0]) : '') : typeof v === 'number' ? xpathNumber(v) : typeof v === 'boolean' ? String(v) : v);
  const num = (v) => (typeof v === 'number' ? v : typeof v === 'boolean' ? Number(v) : xpathToNumber(str(v)));
  const truth = (v) => (Array.isArray(v) ? v.length > 0 : typeof v === 'number' ? v !== 0 && !Number.isNaN(v) : typeof v === 'boolean' ? v : v !== '');
  const compare = (op, a, b) => {
    const plain = (x, y) => {
      if (op === '=' || op === '!=') {
        const same = typeof x === 'boolean' || typeof y === 'boolean' ? truth(x) === truth(y) : typeof x === 'number' || typeof y === 'number' ? num(x) === num(y) : x === y;
        return op === '=' ? same : !same;
      }
      x = num(x); y = num(y);
      return op === '<' ? x < y : op === '>' ? x > y : op === '<=' ? x <= y : x >= y;
    };
    const many = (v, other) => (Array.isArray(v) ? (typeof other === 'boolean' ? [truth(v)] : v.map(text)) : [v]);
    const left = many(a, b), right = many(b, a);
    return left.some((x) => right.some((y) => plain(x, y)));
  };
  const nodes = (v) => (Array.isArray(v) ? v : xpathBad('Invalid type'));
  const first = (args, ctx) => (args.length ? nodes(args[0])[0] : ctx.node);
  const named = (n) => n && /^(el|attr|pi)$/.test(n.kind);
  const FN = {
    last: [0, 0, (a, c) => c.size || xpathBad('Invalid context size')], position: [0, 0, (a, c) => c.pos || xpathBad('Invalid context position')],
    count: [1, 1, (a) => nodes(a[0]).length], id: [1, 1, (a, c) => (c.byId ? c.byId(str(a[0])) : [])],
    'local-name': [0, 1, (a, c) => { const n = first(a, c); return named(n) ? n.local || n.name : ''; }], 'namespace-uri': [0, 1, (a, c) => { const n = first(a, c); return named(n) ? n.ns || '' : ''; }], name: [0, 1, (a, c) => { const n = first(a, c); return named(n) ? n.name : ''; }],
    string: [0, 1, (a, c) => (a.length ? str(a[0]) : text(c.node))], concat: [2, 1e3, (a) => a.map(str).join('')],
    'starts-with': [2, 2, (a) => str(a[0]).startsWith(str(a[1]))], contains: [2, 2, (a) => str(a[0]).includes(str(a[1]))],
    'substring-before': [2, 2, (a) => { const s = str(a[0]), i = s.indexOf(str(a[1])); return i < 0 ? '' : s.slice(0, i); }], 'substring-after': [2, 2, (a) => { const s = str(a[0]), t = str(a[1]), i = s.indexOf(t); return i < 0 ? '' : s.slice(i + t.length); }],
    substring: [2, 3, (a) => { const from = xpathRound(num(a[1])), to = a.length > 2 ? from + xpathRound(num(a[2])) : Infinity; return [...str(a[0])].filter((c, i) => i + 1 >= from && i + 1 < to).join(''); }],
    'string-length': [0, 1, (a, c) => [...(a.length ? str(a[0]) : text(c.node))].length], 'normalize-space': [0, 1, (a, c) => (a.length ? str(a[0]) : text(c.node)).replace(/[ \t\r\n]+/g, ' ').replace(/^ | $/g, '')],
    translate: [3, 3, (a) => { const from = [...str(a[1])], to = [...str(a[2])]; return [...str(a[0])].map((c) => { const i = from.indexOf(c); return i < 0 ? c : to[i] ?? ''; }).join(''); }],
    boolean: [1, 1, (a) => truth(a[0])], not: [1, 1, (a) => !truth(a[0])], true: [0, 0, () => true], false: [0, 0, () => false],
    lang: [1, 1, (a, c) => { for (const n of [c.node, ...above(c.node)]) if (n.kind === 'el') { const l = tree.attrs(n).find((x) => x.name === 'xml:lang'); if (l) { const t = tree.value(l).toLowerCase(), w = str(a[0]).toLowerCase(); return t === w || t.startsWith(w + '-'); } } return false; }],
    number: [0, 1, (a, c) => (a.length ? num(a[0]) : xpathToNumber(text(c.node)))], sum: [1, 1, (a) => nodes(a[0]).reduce((s, n) => s + xpathToNumber(text(n)), 0)],
    floor: [1, 1, (a) => Math.floor(num(a[0]))], ceiling: [1, 1, (a) => Math.ceil(num(a[0]))], round: [1, 1, (a) => xpathRound(num(a[0]))],
  };
  function value(e, ctx) {
    if (e.num !== undefined) return e.num;
    if (e.str !== undefined) return e.str;
    if (e.ref !== undefined) { const v = ctx.variable && ctx.variable(e.ref); return v === undefined || v === null ? xpathBad('Undefined variable') : v; }
    if (e.neg) { const v = num(value(e.neg, ctx)); return e.twice ? v : -v; }
    if (e.filter) return kept(nodes(value(e.filter, ctx)), e.if, ctx);
    if (e.path) return walkPath(e.from ? nodes(value(e.from, ctx)) : [e.root ? rootOf(ctx.node) : ctx.node], e.path, ctx);
    if (e.call !== undefined) {
      const colon = e.call.indexOf(':'), far = colon > 0 && ctx.functions ? '{' + ctx.space(e.call.slice(0, colon)) + '}' + e.call.slice(colon + 1) : '';
      const own = far && Object.hasOwn(ctx.functions, far) ? ctx.functions[far] : Object.hasOwn(FN, e.call) ? FN[e.call] : ctx.functions && Object.hasOwn(ctx.functions, e.call) ? ctx.functions[e.call] : xpathBad(e.call.includes(':') && ctx.space(e.call.split(':')[0]) == null ? 'Undefined namespace prefix' : 'Unregistered function');
      if (e.args.length < own[0] || e.args.length > own[1]) xpathBad('Invalid number of arguments');
      return own[2](e.args.map((x) => value(x, ctx)), ctx);
    }
    if (e.op === 'and') return truth(value(e.a, ctx)) && truth(value(e.b, ctx));
    if (e.op === 'or') return truth(value(e.a, ctx)) || truth(value(e.b, ctx));
    const a = value(e.a, ctx), b = value(e.b, ctx);
    if (e.op === '|') return sorted([...new Set([...nodes(a), ...nodes(b)])]);
    if (/[=<>]/.test(e.op)) return compare(e.op, a, b);
    const x = num(a), y = num(b);
    return e.op === '+' ? x + y : e.op === '-' ? x - y : e.op === 'mul' ? x * y : e.op === 'div' ? x / y : x % y;
  }
  return { value, str, num, truth, text, sorted, rootOf };
}
const xpathRound = (v) => (Number.isFinite(v) ? Math.floor(v + 0.5) : v);
