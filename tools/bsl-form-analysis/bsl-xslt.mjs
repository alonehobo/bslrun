// XSLT 1.0 as ПреобразованиеXSL of 1C does it (libxslt; the answers are recorded in bsl-dom.1c.json), and the
// canonical XML. Works on plain trees { kind, name, local, prefix, ns, attrs, children, value, parent }; the
// declarations of namespaces are attributes of XSL_XMLNS. What is not computed (another file, extensions) throws XslUnknown.
import { xpathParse, xpathTools, XPathError, XPathUnknown } from './bsl-xpath.mjs';

const XSL_NS = 'http://www.w3.org/1999/XSL/Transform', XSL_XMLNS = 'http://www.w3.org/2000/xmlns/', XSL_XML = 'http://www.w3.org/XML/1998/namespace';
export class XslError extends Error {}
export class XslUnknown extends Error {}
const XSL_TREE = { kids: (n) => n.children || [], attrs: (n) => n.attrs || [], parent: (n) => n.parent || null, value: (n) => n.value ?? '' };

const xslSplit = (name) => { const i = name.indexOf(':'); return i < 0 ? ['', name] : [name.slice(0, i), name.slice(i + 1)]; };
const xslAttr = (name, ns, value, parent) => { const [prefix, local] = xslSplit(name); return { kind: 'attr', name, prefix, local, ns, value, parent }; };
const xslDecl = (p, uri, parent) => xslAttr(p ? 'xmlns:' + p : 'xmlns', XSL_XMLNS, uri, parent);
const xslDeclared = (a) => (a.prefix ? a.local : '');

// ---------- the tree of a text read (xmlNodes of bsl-xml.mjs) ----------
export function xslTreeOf(nodes) {
  const doc = { kind: 'doc', name: '#document', children: [], parent: null };
  let at = doc;
  const beside = [...(nodes.comments || [])];
  const put = (n) => { n.parent = at; at.children.push(n); return n; };
  const text = (kind, value) => { const last = at.children[at.children.length - 1]; if (last && last.kind === 'text') last.value += value; else put({ kind, name: '#text', value }); };
  nodes.forEach((x, i) => {
    while (beside.length && beside[0].at <= i) put({ kind: 'comment', name: '#comment', value: beside.shift().value });
    if (x.t === 'error') throw new XslError(x.text.trim());
    if (x.t === 'text' || x.t === 'entity') text('text', x.value);
    else if (x.t === 'pi') put({ kind: 'pi', name: x.name, local: x.name, value: x.value });
    else if (x.t === 'end') at = at.parent;
    else {
      const el = put({ kind: 'el', name: x.name, local: x.local, prefix: x.prefix, ns: x.ns, children: [], line: x.line });
      el.attrs = x.attrs.map((a) => ({ kind: 'attr', name: a.name, prefix: a.prefix, local: a.local, ns: a.ns, value: a.value, parent: el }));
      at = el;
    }
  });
  while (beside.length) put({ kind: 'comment', name: '#comment', value: beside.shift().value });
  return doc;
}

const xslScope = (n) => {
  const m = new Map([['xml', XSL_XML]]), line = [];
  for (let p = n; p; p = p.parent) if (p.kind === 'el') line.unshift(p);
  for (const e of line) for (const a of e.attrs) if (a.ns === XSL_XMLNS) m.set(xslDeclared(a), a.value);
  return m;
};
const xslGet = (n, name) => { const a = n.attrs.find((x) => x.name === name && x.ns !== XSL_XMLNS); return a ? a.value : undefined; };
const xslIs = (n, name) => n.kind === 'el' && n.ns === XSL_NS && (name === undefined || n.local === name);
const XSL_KNOWN = new Set(['apply-imports', 'apply-templates', 'attribute', 'attribute-set', 'call-template', 'choose', 'comment', 'copy', 'copy-of', 'decimal-format', 'element', 'fallback', 'for-each', 'if', 'import', 'include', 'key', 'message', 'namespace-alias', 'number', 'otherwise', 'output', 'param', 'preserve-space', 'processing-instruction', 'sort', 'strip-space', 'stylesheet', 'template', 'text', 'transform', 'value-of', 'variable', 'when', 'with-param']);
const xslBadAt = (kind, n, text) => `${kind} error: file  line ${n.line || 1} element ${n.local}\n\n${text}`;
export const xslFail = (text) => { throw new XslError('Ошибка разбора XML: Фатальная ошибка: \n' + text); };
const xslRunFail = (text) => xslFail(text + '\n\nerror: file \n\nxsltRunStylesheet : run failed');

// ---------- the stylesheet ----------
export function xslCompile(doc) {
  const root = doc.children.find((n) => n.kind === 'el');
  const simple = root && !xslIs(root) && root.attrs.some((a) => a.ns === XSL_NS && a.local === 'version');
  if (!root || (!simple && !xslIs(root, 'stylesheet') && !xslIs(root, 'transform'))) xslFail(xslBadAt('compilation', root || { local: '' }, 'xsltParseStylesheetProcess : document is not a stylesheet'));
  const sheet = { templates: [], named: new Map(), globals: [], keys: [], output: {}, cdata: new Set(), formats: new Map(), sets: new Map(), strip: [], root, params: new Map() };
  // Texts of spaces are not of the stylesheet, but in xsl:text.
  const clean = (n) => {
    if (n.kind !== 'el') return;
    if (!xslIs(n, 'text') && !n.attrs.some((a) => a.name === 'xml:space' && a.value === 'preserve')) n.children = n.children.filter((c) => c.kind !== 'text' || /[^ \t\r\n]/.test(c.value));
    n.children = n.children.filter((c) => c.kind !== 'comment' && c.kind !== 'pi');
    n.children.forEach(clean);
  };
  clean(root);
  const check = (n) => {
    if (n.kind !== 'el') return;
    if (xslIs(n)) {
      if (!XSL_KNOWN.has(n.local)) xslFail(xslBadAt('compilation', n, 'xsltStylePreCompute: unknown xsl:' + n.local));
      if (/^(import|include|apply-imports|namespace-alias|fallback)$/.test(n.local)) throw new XslUnknown();
      for (const name of ['select', 'test']) {
        const t = xslGet(n, name);
        if (t === undefined) continue;
        try { xpathParse(t); } catch (e) {
          if (!(e instanceof XPathError)) throw e;
          if (n.local !== 'value-of') throw new XslUnknown();
          xslFail(xslBadAt('compilation', n, `xsl:value-of : could not compile select expression '${t}'`));
        }
      }
    }
    n.children.forEach(check);
  };
  check(root);
  if (simple) { sheet.templates.push(...xslPatterns('/').map((p) => ({ ...p, body: { kind: 'el', name: 'xsl:template', local: 'template', ns: XSL_NS, attrs: [], children: [root], parent: doc }, mode: '' }))); return sheet; }
  const names = (t) => (t || '').split(/\s+/).filter(Boolean);
  for (const n of root.children) {
    if (!xslIs(n)) continue;
    if (n.local === 'template') {
      const name = xslGet(n, 'name'), match = xslGet(n, 'match'), priority = xslGet(n, 'priority');
      if (name !== undefined) sheet.named.set(name, n);
      if (match !== undefined) for (const p of xslPatterns(match)) sheet.templates.push({ ...p, priority: priority === undefined ? p.priority : Number(priority), body: n, mode: xslGet(n, 'mode') || '' });
    } else if (n.local === 'variable' || n.local === 'param') sheet.globals.push(n);
    else if (n.local === 'key') sheet.keys.push({ name: xslGet(n, 'name'), match: xslPatterns(xslGet(n, 'match')), use: xslGet(n, 'use'), at: n });
    else if (n.local === 'output') { for (const a of n.attrs) if (a.ns !== XSL_XMLNS) sheet.output[a.name] = a.value; for (const x of names(xslGet(n, 'cdata-section-elements'))) sheet.cdata.add(x); } else if (n.local === 'decimal-format') sheet.formats.set(xslGet(n, 'name') || '', Object.fromEntries(n.attrs.filter((a) => a.ns !== XSL_XMLNS).map((a) => [a.name, a.value])));
    else if (n.local === 'attribute-set') sheet.sets.set(xslGet(n, 'name'), [...(sheet.sets.get(xslGet(n, 'name')) || []), n]);
    else if (n.local === 'strip-space' || n.local === 'preserve-space') for (const x of names(xslGet(n, 'elements'))) sheet.strip.push({ name: x, strip: n.local === 'strip-space' });
  }
  return sheet;
}
// The alternatives of a match: { ast, priority }.
function xslPatterns(text) {
  let ast;
  try { ast = xpathParse(text); } catch (e) { if (e instanceof XPathError) throw new XslUnknown(); throw e; }
  const out = [], split = (e) => (e.op === '|' ? (split(e.a), split(e.b)) : out.push(e));
  split(ast);
  return out.map((e) => {
    let priority = 0.5;
    if (e.path && !e.from && !e.root && e.path.length === 1 && !e.path[0].if.length) { const t = e.path[0].test; priority = t.kind ? (t.target !== undefined ? 0 : -0.5) : t.name !== '*' ? 0 : t.prefix ? -0.25 : -0.5; }
    return { ast: e, priority };
  });
}

// ---------- a run ----------
// The function of EXSLT that gives the nodes of a variable, by its prefix.
const XSL_NODES = '{http://exslt.org/common}node-set';
// given: the parameters set by the code — name -> the text of an expression. The result tree.
export function xslRun(sheet, source, given = new Map()) {
  const t = xpathTools(XSL_TREE);
  const spaces = new Map(), scopeOf = (n) => { if (!spaces.has(n)) spaces.set(n, xslScope(n)); return spaces.get(n); };
  if (sheet.strip.length) {
    const rule = (n) => { let best = null, size = -1; for (const r of sheet.strip) { const s = r.name === '*' ? 0 : r.name.endsWith(':*') ? 1 : 2; if (s >= size && (r.name === '*' || r.name === n.name || (s === 1 && n.prefix === r.name.slice(0, -2)))) { best = r; size = s; } } return !!best && best.strip; };
    const go = (n) => { if (n.kind === 'el' && rule(n)) n.children = n.children.filter((c) => c.kind !== 'text' || /[^ \t\r\n]/.test(c.value)); n.children.forEach((c) => c.children && go(c)); };
    go(source);
  }
  const out = { kind: 'doc', name: '#document', children: [], parent: null };
  const ids = new Map(), keyTables = new Map();
  const globals = new Map(), running = new Set();
  let steps = 0, depth = 0;

  const env = (c, at) => ({
    node: c.node, pos: c.pos, size: c.size, space: (p) => scopeOf(at).get(p),
    variable: (name) => lookup(c, name, at),
    functions: {
      current: [0, 0, () => [c.node]], [XSL_NODES]: [1, 1, (a) => (Array.isArray(a[0]) ? a[0] : [{ kind: 'text', name: '#text', value: t.str(a[0]), parent: null }])],
      'generate-id': [0, 1, (a, x) => { const n = a.length ? a[0][0] : x.node; if (!n) return ''; if (!ids.has(n)) ids.set(n, 'id' + (ids.size + 1)); return ids.get(n); }],
      key: [2, 2, (a) => {
        const name = t.str(a[0]);
        if (!keyTables.has(name)) {
          const m = new Map();
          const visit = (n) => {
            for (const k of sheet.keys) if (k.name === name && k.match.some((p) => matches(p.ast, n, { ...c }, k.at))) {
              const v = t.value(xpathParse(k.use), env({ ...c, node: n, pos: 1, size: 1 }, k.at));
              for (const s of Array.isArray(v) ? v.map(t.text) : [t.str(v)]) m.set(s, [...(m.get(s) || []), n]);
            }
            for (const x of [...(n.attrs || []), ...(n.children || [])]) visit(x);
          };
          visit(source);
          keyTables.set(name, m);
        }
        return t.sorted([...new Set((Array.isArray(a[1]) ? a[1].map(t.text) : [t.str(a[1])]).flatMap((s) => keyTables.get(name).get(s) || []))]);
      }],
      'format-number': [2, 3, (a) => xslFormat(t.num(a[0]), t.str(a[1]), sheet.formats.get(a.length > 2 ? t.str(a[2]) : '') || {})],
      'system-property': [1, 1, (a) => ({ 'xsl:version': '1.0', 'xsl:vendor': 'libxslt', 'xsl:vendor-url': 'http://xmlsoft.org/XSLT/' })[t.str(a[0])] ?? ''],
      'element-available': [1, 1, (a) => /^xsl:/.test(t.str(a[0])) && XSL_KNOWN.has(t.str(a[0]).slice(4))],
      document: [1, 2, () => { throw new XslUnknown(); }], 'function-available': [1, 1, () => { throw new XslUnknown(); }], 'unparsed-entity-uri': [1, 1, () => ''],
    },
  });
  const evaluate = (text, c, at) => {
    try { return t.value(xpathParse(text), env(c, at)); } catch (e) {
      if (e instanceof XPathUnknown || (e instanceof XPathError && e.message !== 'Undefined variable')) throw new XslUnknown();
      throw e;
    }
  };
  const lookup = (c, name, at) => {
    for (let s = c.vars; s; s = s.up) if (s.name === name) return s.value;
    const g = sheet.globals.filter((n) => xslGet(n, 'name') === name).pop();
    if (!g || running.has(name)) return xslRunFail(xslBadAt('runtime', at, `Variable '${name}' has not been declared.`) + '\n\n' + xslBadAt('runtime', at, 'XPath evaluation returned no result.'));
    if (!globals.has(name)) {
      running.add(name);
      globals.set(name, g.local === 'param' && given.has(name) ? userValue(name) : bound(g, { node: source, pos: 1, size: 1, vars: null }));
      running.delete(name);
    }
    return globals.get(name);
  };
  const userValue = (name) => {
    try { return t.value(xpathParse(given.get(name)), { node: source, pos: 1, size: 1, space: () => undefined }); } catch (e) {
      if (e instanceof XPathError) return xslRunFail(`runtime error\n\nEvaluating user parameter ${name} failed`);
      throw e;
    }
  };
  // The value of xsl:variable, xsl:param, xsl:with-param: an expression or the tree inside, '' without both.
  const bound = (n, c) => {
    const select = xslGet(n, 'select');
    if (select !== undefined) return evaluate(select, c, n);
    if (!n.children.length) return '';
    const frag = { kind: 'doc', name: '#document', children: [], parent: null };
    body(n, c, frag);
    return [frag];
  };
  // A node is matched when some node around it gives it by the expression.
  const matches = (ast, node, c, at) => {
    if (ast.path && !ast.from) {
      const check = (i, n) => {
        const s = ast.path[i];
        if (s.axis === 'descendant-or-self') { if (i === 0) return true; for (let p = n; p; p = p.parent) if (check(i - 1, p)) return true; return false; }
        const up = n.parent;
        if (!up || (s.axis !== 'child' && s.axis !== 'attribute')) return false;
        if (s.test.kind !== 'node' || s.if.length || n.kind === 'attr') { if (!t.value({ path: [s] }, env({ ...c, node: up, pos: 1, size: 1 }, at)).includes(n)) return false; } else if (s.axis === 'attribute') return false;
        if (i === 0) return !ast.root || up.kind === 'doc';
        return check(i - 1, up);
      };
      if (!ast.path.length) return node.kind === 'doc';
      return check(ast.path.length - 1, node);
    }
    return node.kind !== 'doc' && t.value(ast, env({ ...c, node }, at)).includes(node);
  };
  const templateFor = (node, mode, c) => {
    let best = null;
    for (const x of sheet.templates) if (x.mode === mode && (!best || x.priority >= best.priority) && matches(x.ast, node, c, x.body)) best = x;
    return best && best.body;
  };
  const apply = (nodes, mode, c, params, to) => {
    nodes.forEach((node, i) => {
      if (++steps > 2e5) throw new XslUnknown();
      const own = { node, pos: i + 1, size: nodes.length, vars: null, mode };
      const tpl = templateFor(node, mode, own);
      if (tpl) template(tpl, own, params, to);
      else if (node.kind === 'doc' || node.kind === 'el') apply(node.children, mode, own, new Map(), to);
      else if (node.kind === 'text' || node.kind === 'cdata' || node.kind === 'attr') text(to, node.value);
    });
  };
  const template = (tpl, c, params, to) => {
    if (++depth > 1000) throw new XslUnknown();
    body(tpl, { ...c, vars: null, params }, to);
    depth--;
  };
  const text = (to, value, raw) => {
    if (!value) return;
    const last = to.children[to.children.length - 1];
    if (last && last.kind === 'text' && !last.raw === !raw) last.value += value;
    else to.children.push({ kind: 'text', name: '#text', value, parent: to, ...(raw ? { raw: true } : {}) });
  };
  const inText = (n, c) => { const f = { kind: 'doc', children: [], parent: null }; body(n, c, f); return t.text(f); };
  // An attribute value template.
  const avt = (value, c, at) => {
    let r = '';
    for (let i = 0; i < value.length; i++) {
      const ch = value[i];
      if ((ch === '{' || ch === '}') && value[i + 1] === ch) { r += ch; i++; continue; }
      if (ch !== '{') { r += ch; continue; }
      let j = i + 1, q = '';
      for (; j < value.length && (q || value[j] !== '}'); j++) { if (q) { if (value[j] === q) q = ''; } else if (value[j] === '"' || value[j] === "'") q = value[j]; }
      r += t.str(evaluate(value.slice(i + 1, j), c, at));
      i = j;
    }
    return r;
  };
  const attribute = (to, a) => {
    if (to.kind !== 'el' || to.children.length) return;
    a.parent = to;
    const i = to.attrs.findIndex((x) => x.ns === a.ns && x.local === a.local);
    if (i >= 0) to.attrs[i] = a; else to.attrs.push(a);
  };
  const seen = (to, prefix) => { for (let p = to; p; p = p.parent) if (p.kind === 'el') { const a = p.attrs.find((x) => x.ns === XSL_XMLNS && xslDeclared(x) === prefix); if (a) return a.value; } return prefix ? undefined : ''; };
  const declare = (el, prefix, uri) => { if (prefix !== 'xml' && seen(el, prefix) !== uri) { const k = el.attrs.filter((a) => a.ns === XSL_XMLNS).length; el.attrs.splice(k, 0, xslDecl(prefix, uri, el)); } };
  const element = (to, name, ns) => { const [prefix, local] = xslSplit(name), el = { kind: 'el', name, prefix, local, ns, attrs: [], children: [], parent: to }; to.children.push(el); return el; };
  const copy = (n, to) => {
    if (n.kind === 'doc') { n.children.forEach((c) => copy(c, to)); return; }
    if (n.kind === 'attr') { if (n.ns !== XSL_XMLNS) { if (n.ns && to.kind === 'el') declare(to, n.prefix, n.ns); attribute(to, xslAttr(n.name, n.ns, n.value)); } return; }
    if (n.kind === 'text') { text(to, n.value, n.raw); return; }
    if (n.kind !== 'el') { to.children.push({ ...n, parent: to }); return; }
    const el = element(to, n.name, n.ns);
    for (const [p, uri] of scopeOf(n)) declare(el, p, uri);
    if (!n.ns && seen(el, '')) declare(el, '', '');
    for (const a of n.attrs) if (a.ns !== XSL_XMLNS) el.attrs.push({ ...a, parent: el });
    n.children.forEach((c) => copy(c, el));
  };
  const useSets = (names, c, el) => { for (const s of (names || '').split(/\s+/).filter(Boolean)) for (const n of sheet.sets.get(s) || []) { useSets(xslGet(n, 'use-attribute-sets'), c, el); body(n, { ...c, vars: null }, el); } };
  const sortBy = (nodes, sorts, c) => {
    if (!sorts.length) return nodes;
    const keys = sorts.map((s) => ({ down: avt(xslGet(s, 'order') || '', c, s) === 'descending', number: avt(xslGet(s, 'data-type') || '', c, s) === 'number', select: xslGet(s, 'select') || '.', at: s }));
    const rows = nodes.map((n, i) => ({ n, i, k: keys.map((k) => { const v = evaluate(k.select, { ...c, node: n, pos: i + 1, size: nodes.length }, k.at); return k.number ? t.num(v) : t.str(v); }) }));
    const less = (a, b) => (typeof a === 'number' ? (Number.isNaN(a) ? (Number.isNaN(b) ? 0 : -1) : Number.isNaN(b) ? 1 : a - b) : a < b ? -1 : a > b ? 1 : 0);
    return rows.sort((a, b) => { for (let j = 0; j < keys.length; j++) { const d = less(a.k[j], b.k[j]); if (d) return keys[j].down ? -d : d; } return a.i - b.i; }).map((r) => r.n);
  };
  const passed = (n, c) => new Map(n.children.filter((x) => xslIs(x, 'with-param')).map((x) => [xslGet(x, 'name'), bound(x, c)]));
  const nameAt = (name, n, c) => { const [p] = xslSplit(name); const ns = xslGet(n, 'namespace'); return ns !== undefined ? avt(ns, c, n) : p || n.local === 'element' ? scopeOf(n).get(p) || '' : ''; };

  const body = (n, c, to) => {
    c = { ...c };
    for (const x of n.children) {
      if (++steps > 1e6) throw new XslUnknown();
      if (x.kind === 'text') { text(to, x.value); continue; }
      if (!xslIs(x)) {
        const el = element(to, x.name, x.ns);
        const hidden = new Set([...xslHidden(x)]);
        for (const [p, uri] of scopeOf(x)) if (uri !== XSL_NS && !hidden.has(p || '#default')) declare(el, p, uri);
        if (x.ns) declare(el, x.prefix, x.ns); else if (seen(el, '')) declare(el, '', '');
        useSets((x.attrs.find((a) => a.ns === XSL_NS && a.local === 'use-attribute-sets') || {}).value, c, el);
        for (const a of x.attrs) if (a.ns !== XSL_XMLNS && a.ns !== XSL_NS) attribute(el, xslAttr(a.name, a.ns, avt(a.value, c, x)));
        body(x, c, el);
        continue;
      }
      const get = (name) => xslGet(x, name);
      switch (x.local) {
        case 'value-of': text(to, t.str(evaluate(get('select'), c, x)), get('disable-output-escaping') === 'yes'); break;
        case 'text': text(to, x.children.map((y) => y.value).join(''), get('disable-output-escaping') === 'yes'); break;
        case 'apply-templates': {
          const v = get('select') === undefined ? c.node.children || [] : evaluate(get('select'), c, x);
          if (!Array.isArray(v)) throw new XslUnknown();
          apply(sortBy(v, x.children.filter((y) => xslIs(y, 'sort')), c), get('mode') || '', c, passed(x, c), to);
          break;
        }
        case 'call-template': { const tpl = sheet.named.get(get('name')); if (!tpl) throw new XslUnknown(); template(tpl, c, passed(x, c), to); break; }
        case 'for-each': {
          const v = evaluate(get('select'), c, x);
          if (!Array.isArray(v)) throw new XslUnknown();
          const inner = { ...x, children: x.children.filter((y) => !xslIs(y, 'sort')) };
          spaces.set(inner, scopeOf(x));
          sortBy(v, x.children.filter((y) => xslIs(y, 'sort')), c).forEach((node, i, all) => body(inner, { ...c, node, pos: i + 1, size: all.length }, to));
          break;
        }
        case 'if': if (t.truth(evaluate(get('test'), c, x))) body(x, c, to); break;
        case 'choose': { const one = x.children.find((y) => xslIs(y, 'otherwise') || (xslIs(y, 'when') && t.truth(evaluate(xslGet(y, 'test'), c, y)))); if (one) body(one, c, to); break; }
        case 'param': if (c.params && c.params.has(get('name'))) { c.vars = { name: get('name'), value: c.params.get(get('name')), up: c.vars }; break; } // falls through
        case 'variable': c.vars = { name: get('name'), value: bound(x, c), up: c.vars }; break;
        case 'element': { const name = avt(get('name'), c, x), ns = nameAt(name, x, c), el = element(to, name, ns); declare(el, el.prefix, ns); useSets(get('use-attribute-sets'), c, el); body(x, c, el); break; }
        case 'attribute': {
          let name = avt(get('name'), c, x);
          const ns = nameAt(name, x, c);
          if (ns && to.kind === 'el') { let [p, l] = xslSplit(name); if (!p) { p = 'ns_1'; name = p + ':' + l; } declare(to, p, ns); }
          attribute(to, xslAttr(name, ns, inText(x, c)));
          break;
        }
        case 'comment': to.children.push({ kind: 'comment', name: '#comment', value: inText(x, c), parent: to }); break;
        case 'processing-instruction': { const name = avt(get('name'), c, x); to.children.push({ kind: 'pi', name, local: name, value: inText(x, c), parent: to }); break; }
        case 'copy-of': { const v = evaluate(get('select'), c, x); if (Array.isArray(v)) v.forEach((y) => copy(y, to)); else text(to, t.str(v)); break; }
        case 'copy': {
          const y = c.node;
          if (y.kind === 'doc') { body(x, c, to); break; }
          if (y.kind !== 'el') { copy(y, to); break; }
          const el = element(to, y.name, y.ns);
          for (const [p, uri] of scopeOf(y)) declare(el, p, uri);
          useSets(get('use-attribute-sets'), c, el);
          body(x, c, el);
          break;
        }
        case 'number': {
          if (x.attrs.some((a) => !/^(value|format)$/.test(a.name)) || !/^(1|01|a|A|i|I|)[.)]?$/.test(get('format') || '')) throw new XslUnknown();
          const v = get('value') !== undefined ? Math.round(t.num(evaluate(get('value'), c, x))) : c.node.parent ? c.node.parent.children.filter((y) => y.kind === c.node.kind && y.name === c.node.name).indexOf(c.node) + 1 : 0;
          const f = /^(1|01|a|A|i|I|)([.)]?)$/.exec(get('format') || '1');
          text(to, xslCount(v, f[1]) + f[2]);
          break;
        }
        case 'message': { const m = inText(x, c); if (get('terminate') === 'yes') xslFail(m + '\n\n\nerror: file \n\nxsltRunStylesheet : run failed'); xslFail(m); break; }
        case 'sort': case 'with-param': break;
        default: throw new XslUnknown();
      }
    }
  };
  for (const g of sheet.globals) lookup({ vars: null }, xslGet(g, 'name'), g);
  apply([source], '', { node: source, pos: 1, size: 1, vars: null }, new Map(), out);
  return out;
}
// The prefixes a literal element does not bring to the result.
function xslHidden(n) {
  const out = new Set();
  for (let p = n; p; p = p.parent) if (p.kind === 'el') for (const a of p.attrs) if (/^(exclude-result-prefixes|extension-element-prefixes)$/.test(a.local) && (a.ns === XSL_NS || p.ns === XSL_NS)) for (const x of a.value.split(/\s+/)) out.add(x);
  return out;
}
function xslCount(v, f) {
  if (f === '01') return String(v).padStart(2, '0');
  if (/^[aA]$/.test(f) && v > 0) { let r = ''; for (let k = v; k > 0; k = Math.floor((k - 1) / 26)) r = String.fromCharCode(97 + ((k - 1) % 26)) + r; return f === 'A' ? r.toUpperCase() : r; }
  if (/^[iI]$/.test(f) && v > 0) { let r = '', k = v; for (const [n, s] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (k >= n) { r += s; k -= n; } return f === 'I' ? r.toUpperCase() : r; }
  return String(v);
}
function xslFormat(v, pattern, f) {
  const point = f['decimal-separator'] || '.', comma = f['grouping-separator'] || ',', minus = f['minus-sign'] || '-', percent = f.percent || '%', zero = f['zero-digit'] || '0', digit = f.digit || '#', between = f['pattern-separator'] || ';';
  if (Number.isNaN(v)) return f.NaN || 'NaN';
  const parts = pattern.split(between), negative = v < 0;
  const use = negative && parts.length > 1 ? parts[1] : parts[0];
  const of = (c) => c === point || c === comma || c === zero || c === digit;
  let a = 0, b = use.length;
  while (a < b && !of(use[a])) a++;
  while (b > a && !of(use[b - 1])) b--;
  const mask = use.slice(a, b), head = use.slice(0, a), tail = use.slice(b);
  if ([...mask].some((c) => !of(c)) || mask.split(point).length > 2) xslFail(`error\n\nxsltFormatNumberConversion : error in format string '${pattern}', using default`);
  const sign = negative && parts.length < 2 ? minus : '';
  if (!Number.isFinite(v)) return sign + head + (f.infinity || 'Infinity') + tail;
  const [whole, frac = ''] = mask.split(point);
  let size = Math.abs(v);
  if ((head + tail).includes(percent)) size *= 100; else if ((head + tail).includes(f['per-mille'] || '‰')) size *= 1000;
  const most = frac.length, least = [...frac].filter((c) => c === zero).length, lead = [...whole].filter((c) => c === zero).length, group = whole.includes(comma) ? whole.length - whole.lastIndexOf(comma) - 1 : 0;
  const scale = 10 ** most, shown = (Math.floor(size * scale + 0.5) / scale).toFixed(most);
  let [i, d = ''] = shown.split('.');
  while (d.length > least && d.endsWith('0')) d = d.slice(0, -1);
  i = i.padStart(lead, '0');
  if (group) i = i.replace(new RegExp(`\\B(?=(\\d{${group}})+$)`, 'g'), comma);
  return sign + head + i + (d ? point + d : '') + tail;
}

// ---------- writing ----------
const xslText = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;');
// Without an encoding an attribute has letters over ASCII by their numbers.
const xslValue = (t, ascii) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;').replace(/\r/g, '&#13;').replace(/\t/g, '&#9;').replace(/[\u0080-\u{10ffff}]/gu, (c) => (ascii ? '&#x' + c.codePointAt(0).toString(16).toUpperCase() + ';' : c));
const xslSorted = (el) => [...el.attrs.filter((a) => a.ns === XSL_XMLNS), ...el.attrs.filter((a) => a.ns !== XSL_XMLNS)];
function xslXml(n, o, indent, level) {
  if (n.kind === 'text') return n.raw ? n.value : o.cdata.has(n.parent.name) ? '<![CDATA[' + n.value.replace(/]]>/g, ']]]]><![CDATA[>') + ']]>' : xslText(n.value);
  if (n.kind === 'cdata') return '<![CDATA[' + n.value + ']]>';
  if (n.kind === 'comment') return '<!--' + n.value + '-->';
  if (n.kind === 'pi') return '<?' + n.name + (n.value ? ' ' + n.value : '') + '?>';
  const head = '<' + n.name + xslSorted(n).map((a) => ' ' + a.name + '="' + xslValue(a.value, !o.encoding) + '"').join('');
  if (!n.children.length) return head + '/>';
  const inner = indent && !n.children.some((c) => c.kind === 'text' || c.kind === 'cdata');
  const pad = (k) => (inner ? '\n' + '  '.repeat(k) : '');
  return head + '>' + n.children.map((c) => pad(level + 1) + xslXml(c, o, inner, level + 1)).join('') + pad(level) + '</' + n.name + '>';
}
const XSL_EMPTY = new Set('area base basefont br col frame hr img input isindex link meta param'.split(' '));
const XSL_INLINE = new Set('a abbr acronym applet b basefont bdo big br button cite code del dfn em embed font i iframe img input ins kbd label map object q s samp script select small span strike strong sub sup textarea tt u var'.split(' '));
const XSL_BLOCK = new Set('address area base blockquote body caption center col colgroup dd dir div dl dt fieldset form frame frameset h1 h2 h3 h4 h5 h6 head hr html isindex legend li link menu meta noframes noscript ol optgroup option p param pre style table tbody td tfoot th thead title tr ul'.split(' '));
export const XSL_BOOLEAN = new Set('checked compact declare defer disabled ismap multiple nohref noresize noshade nowrap readonly selected'.split(' '));
function xslHtml(n, format) {
  if (n.kind === 'text') return n.raw || /^(script|style)$/i.test(n.parent.name || '') ? n.value : xslText(n.value);
  if (n.kind === 'comment') return '<!--' + n.value + '-->';
  if (n.kind === 'pi') return '<?' + n.name + (n.value ? ' ' + n.value : '') + '>';
  const tag = n.ns ? '' : n.name.toLowerCase(), empty = XSL_EMPTY.has(tag), known = empty || XSL_INLINE.has(tag) || XSL_BLOCK.has(tag), block = known && !XSL_INLINE.has(tag);
  const plain = (x) => x.kind === 'text', p = n.parent, all = p.children, next = all[all.indexOf(n) + 1], first = n.children[0], last = n.children[n.children.length - 1];
  const after = next && !plain(next) && p.kind === 'el' && p.name[0] !== 'p' ? '\n' : '';
  const value = (a) => xslValue(/^(href|action|src)$/i.test(a.name) || (a.name === 'name' && tag === 'a') ? a.value.trimStart().replace(/[^\x21-\x7e]/gu, (c) => encodeURIComponent(c)) : a.value, false).replace(/&#9;/g, '\t').replace(/&#10;/g, '\n');
  const head = '<' + n.name + xslSorted(n).map((a) => ' ' + a.name + (XSL_BOOLEAN.has(a.name.toLowerCase()) && !a.ns ? '' : '="' + value(a) + '"')).join('') + '>';
  if (empty) return head + (format && block ? after : '');
  if (!first) return head + (tag === 'li' ? '' : '</' + n.name + '>') + (format ? after : '');
  const open = format && block && first !== last && n.name[0] !== 'p';
  return head + (open && !plain(first) ? '\n' : '') + n.children.map((c) => xslHtml(c, format)).join('') + (open && !plain(last) ? '\n' : '') + '</' + n.name + '>' + (format && block ? after : '');
}
// The result as a text by xsl:output.
export function xslWrite(sheet, out) {
  const o = sheet.output, kids = out.children, root = kids.find((n) => n.kind === 'el');
  if (!kids.length) return '';
  const html = !o.method && root && !root.ns && root.name.toLowerCase() === 'html' && !kids.slice(0, kids.indexOf(root)).some((n) => n.kind === 'text' && /[^ \t\r\n]/.test(n.value));
  if (o.method === 'text') return xpathTools(XSL_TREE).text(out);
  const doctype = root && (o['doctype-public'] || o['doctype-system']) ? '<!DOCTYPE ' + root.name + (o['doctype-public'] ? ' PUBLIC "' + o['doctype-public'] + '"' + (o['doctype-system'] ? ' "' + o['doctype-system'] + '"' : '') : ' SYSTEM "' + o['doctype-system'] + '"') + '>\n' : '';
  if (o.method === 'html' || html) {
    const head = root && root.children.find((n) => n.kind === 'el' && n.name.toLowerCase() === 'head');
    if (head) {
      head.children = head.children.filter((n) => !(n.kind === 'el' && n.name.toLowerCase() === 'meta' && n.attrs.some((a) => a.name.toLowerCase() === 'http-equiv' && /^content-type$/i.test(a.value))));
      const meta = { kind: 'el', name: 'meta', prefix: '', local: 'meta', ns: '', children: [], parent: head };
      meta.attrs = [xslAttr('http-equiv', '', 'Content-Type', meta), xslAttr('content', '', 'text/html; charset=' + (o.encoding || 'UTF-8'), meta)];
      head.children.unshift(meta);
    }
    return doctype + kids.map((n) => xslHtml(n, o.indent !== 'no')).join('') + '\n';
  }
  if (o.method && o.method !== 'xml') throw new XslUnknown();
  const decl = o['omit-xml-declaration'] === 'yes' ? '' : '<?xml version="' + (o.version || '1.0') + '"' + (o.encoding ? ' encoding="' + o.encoding + '"' : '') + (o.standalone ? ' standalone="' + o.standalone + '"' : '') + '?>\n';
  return decl + doctype + kids.map((n) => xslXml(n, { encoding: o.encoding, cdata: sheet.cdata }, o.indent === 'yes', 0)).join('') + '\n';
}

// The canonical XML (1.0, without comments) of a tree.
export function xslCanonical(doc) {
  const text = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
  const value = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;').replace(/\r/g, '&#xD;');
  const by = (f) => (a, b) => { const x = f(a), y = f(b); return x < y ? -1 : x > y ? 1 : 0; };
  const go = (n, scope) => {
    if (n.kind === 'text' || n.kind === 'cdata') return text(n.value);
    if (n.kind === 'pi') return '<?' + n.name + (n.value ? ' ' + n.value : '') + '?>';
    if (n.kind !== 'el') return '';
    const inner = new Map(scope);
    const own = n.attrs.filter((a) => a.ns === XSL_XMLNS && (scope.get(xslDeclared(a)) ?? '') !== a.value).sort(by(xslDeclared));
    for (const a of own) inner.set(xslDeclared(a), a.value);
    const attrs = n.attrs.filter((a) => a.ns !== XSL_XMLNS).sort(by((a) => (a.ns || '') + '\u0000' + a.local));
    return '<' + n.name + [...own, ...attrs].map((a) => ' ' + a.name + '="' + value(a.value) + '"').join('') + '>' + n.children.map((c) => go(c, inner)).join('') + '</' + n.name + '>';
  };
  const root = doc.kind === 'doc' ? doc.children.findIndex((n) => n.kind === 'el') : 0;
  return doc.kind !== 'doc' ? go(doc, new Map()) : doc.children.filter((n) => n.kind === 'el' || n.kind === 'pi').map((n) => { const i = doc.children.indexOf(n); return (n.kind === 'pi' && i > root ? '\n' : '') + go(n, new Map()) + (n.kind === 'pi' && i < root ? '\n' : ''); }).join('');
}
