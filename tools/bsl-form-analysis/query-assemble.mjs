// The texts a query gets on the branches of its method: the analysis runs the method to the line that
// executes it (evaluateAt, «Собрать запрос по коду») and computes Запрос.Текст there, once for each
// answer to the conditions it meets — every answer of up to five conditions, else all Ложь, all Истина
// and each one Истина alone. A text the run cannot compute (a call not followed, a value not known) is left.
//
// assembledTexts(index, { rel, owner, line, expression }) -> [{ text, conditions: { text: bool } }]

import { evaluateAt, evaluateVariants } from './query-from-code.mjs';

const ALL_BELOW = 5;
// The interpreter's budget of a check: a method of its own module, its calls followed a little.
const BUDGET = { maxSteps: 150_000, pureSteps: 30_000, callSteps: 30_000, nestedCallSteps: 10_000 };

// deadline: the time (Date.now()) the runs stop at; the texts computed by then are given.
export function assembledTexts(index, { rel, owner = '', line, expression, deadline = Infinity }) {
  // check: the line's value on the answers given, no other runs to find the way to it.
  const job = { rel, owner, line, variable: '', expression, mocks: { conditions: {}, values: {} }, budget: BUDGET, check: true };
  let first;
  try { first = evaluateAt(index, job); } catch { return []; }
  if (!first || first.error) return [];
  const conditions = first.conditions || [];
  // Nothing computed and nothing to answer: no branch gives a text.
  if (!conditions.length && first.kind !== 'str') return [];
  if (!conditions.length) return first.kind === 'str' && first.text != null ? [{ text: first.text, conditions: {} }] : [];
  const answers = [];
  if (conditions.length <= ALL_BELOW) {
    for (let mask = 0; mask < 1 << conditions.length; mask++) answers.push(Object.fromEntries(conditions.map((c, i) => [c, !!(mask & (1 << i))])));
  } else {
    answers.push(Object.fromEntries(conditions.map((c) => [c, false])), Object.fromEntries(conditions.map((c) => [c, true])));
    for (const c of conditions) answers.push(Object.fromEntries(conditions.map((x) => [x, x === c])));
  }
  const runs = [];
  for (const a of answers) {
    if (Date.now() > deadline) break;
    try { runs.push(evaluateVariants(index, { ...job, variants: [{ conditions: a, values: {} }] })[0]); } catch { runs.push(null); }
  }
  const out = [];
  const seen = new Set();
  runs.forEach((r, i) => {
    if (!r || r.error || r.kind !== 'str' || r.text == null || seen.has(r.text)) return;
    seen.add(r.text);
    out.push({ text: r.text, conditions: answers[i] });
  });
  return out;
}
