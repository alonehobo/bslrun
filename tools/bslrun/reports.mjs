// The result of `bslrun check` for people (text) and for CI: SARIF (GitHub, IDEs), JUnit (Jenkins, GitLab tests),
// GitLab Code Quality, SonarQube generic issues.
export const RULES = {
  compile: 'Ошибка компиляции модуля',
  static: 'Имя, свойство, метод или параметры, с которыми код не выполнится',
  context: 'Имя недоступно в контексте выполнения',
  execution: 'Ошибка при выполнении метода',
  type: 'Значение не того типа приводится при присваивании',
  data: 'Ошибка при некоторых данных',
  spelling: 'Возможная опечатка в имени',
};
const rule = (id) => RULES[id] || id;
const full = (e) => e.message + (e.when.length ? ' — при: ' + e.when.join('; ') : '') + (e.context.length ? ' [' + e.context.join(', ') + ']' : '');
const count = (r, level) => r.issues.filter((e) => e.level === level).length;
const LABEL = { error: 'ошибка', warning: 'предупреждение', note: 'замечание' };

export function text(r) {
  const out = r.issues.map((e) => e.path + ':' + e.line + ': ' + LABEL[e.level] + ' [' + e.rule + ']' + (e.method ? ' ' + e.method : '') + ': ' + full(e));
  for (const f of r.failures) out.push(f.path + ': НЕ ПРОВЕРЕН: ' + f.message);
  for (const u of r.unfinished) out.push(u.path + ':' + u.line + ': метод проверен не до конца: ' + u.method + ' — ' + u.message);
  out.push('Модулей ' + r.modules + ' (с выполнением методов ' + r.executed + '), ошибок ' + count(r, 'error') + ', предупреждений ' + count(r, 'warning')
    + (count(r, 'note') ? ', замечаний ' + count(r, 'note') : '') + (r.known ? ', известных из базового списка ' + r.known : '')
    + (r.unfinished.length ? ', методов не до конца ' + r.unfinished.length : '') + (r.failures.length ? ', не проверено модулей ' + r.failures.length : '')
    + ', ' + r.seconds.toFixed(1) + ' с');
  return out.join('\n');
}

const uri = (p) => (/^[A-Za-z]:\//.test(p) ? 'file:///' : '') + p.split('/').map((s) => (/^[A-Za-z]:$/.test(s) ? s : encodeURIComponent(s))).join('/');

function sarif(r, version) {
  const ids = Object.keys(RULES);
  const place = (p, line, col, endCol) => [{ physicalLocation: { artifactLocation: { uri: uri(p) }, region: { startLine: line, ...(col ? { startColumn: col, ...(endCol > col ? { endColumn: endCol } : {}) } : {}) } } }];
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json', version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'bslrun', version, informationUri: 'https://github.com/alonehobo/bslrun', rules: ids.map((id) => ({ id, shortDescription: { text: rule(id) } })) } },
      columnKind: 'utf16CodeUnits',
      results: r.issues.map((e) => ({ ruleId: e.rule, ...(ids.includes(e.rule) ? { ruleIndex: ids.indexOf(e.rule) } : {}), level: e.level, message: { text: full(e) },
        locations: place(e.path, e.line, e.col, e.endCol), partialFingerprints: { 'bslrun/v1': e.fingerprint } })),
      invocations: [{ executionSuccessful: !r.failures.length, toolExecutionNotifications: [
        ...r.failures.map((f) => ({ level: 'error', message: { text: 'Модуль не проверен: ' + f.message }, locations: place(f.path, 1) })),
        ...r.unfinished.map((u) => ({ level: 'note', message: { text: 'Метод ' + u.method + ' проверен не до конца: ' + u.message }, locations: place(u.path, u.line) }))] }],
    }],
  };
}

const xml = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"\n]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\n': '&#10;' })[c]);

/** A test per module with something found: failed by its errors, the rest goes to its output. */
function junit(r) {
  const by = new Map();
  const of = (p) => by.get(p) || by.set(p, { errors: [], other: [], failure: null }).get(p);
  for (const e of r.issues) of(e.path)[e.level === 'error' ? 'errors' : 'other'].push(e.line + ': ' + full(e));
  for (const f of r.failures) of(f.path).failure = f.message;
  const list = [...by].map(([p, x]) => '    <testcase classname="bslrun" name="' + xml(p) + '">'
    + (x.failure ? '<error message="' + xml(x.failure) + '"/>' : '')
    + (x.errors.length ? '<failure message="' + xml(x.errors[0]) + '">' + xml(x.errors.join('\n')) + '</failure>' : '')
    + (x.other.length ? '<system-out>' + xml(x.other.join('\n')) + '</system-out>' : '') + '</testcase>');
  const clean = r.modules - by.size;
  if (clean) list.push('    <testcase classname="bslrun" name="' + xml('без ошибок: ' + clean + ' модулей') + '"/>');
  const failures = [...by.values()].filter((x) => x.errors.length).length;
  return '<?xml version="1.0" encoding="UTF-8"?>\n<testsuites>\n  <testsuite name="bslrun" tests="' + list.length + '" failures="' + failures + '" errors="' + r.failures.length
    + '" time="' + r.seconds.toFixed(3) + '">\n' + list.join('\n') + '\n  </testsuite>\n</testsuites>\n';
}

const gitlab = (r) => r.issues.map((e) => ({ description: full(e), check_name: 'bslrun/' + e.rule, fingerprint: e.fingerprint,
  severity: { error: 'major', warning: 'minor', note: 'info' }[e.level], location: { path: e.path, lines: { begin: e.line } } }));

const sonar = (r) => ({ issues: r.issues.map((e) => ({ engineId: 'bslrun', ruleId: e.rule, severity: { error: 'MAJOR', warning: 'MINOR', note: 'INFO' }[e.level],
  type: e.level === 'error' ? 'BUG' : 'CODE_SMELL', primaryLocation: { message: full(e), filePath: e.path, textRange: { startLine: e.line } } })) });

const json = (x) => JSON.stringify(x, null, 2) + '\n';
export const FORMATS = { text: (r) => text(r) + '\n', json: (r) => json(r), sarif: (r, version) => json(sarif(r, version)), junit, gitlab: (r) => json(gitlab(r)), sonar: (r) => json(sonar(r)) };
