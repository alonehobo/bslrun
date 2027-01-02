// Balances of a data composition: the opening balance of a group is that of its first period, the closing one that of its last — for every set of
// dimensions, added up after that. In a period with no records of a set its balance is carried over from the nearest one, and its groups are there.
// The rules are those of 1C 8.3.27 on a made-up table of values.
import { dcKey } from './bsl-dcs.mjs';

const dbaFlag = (v) => v === 'true';
/** The role of a field of a data set by the text of its parts: { dimension } | { period: number } | { balance: 'opening' | 'closing', group }. */
export function dcRoleOf(read) {
  if (Number(read('periodNumber')) > 0) return { period: Number(read('periodNumber')) };
  if (dbaFlag(read('balance')) && /^(Opening|Closing)Balance$/.test(read('balanceType'))) return { balance: read('balanceType') === 'OpeningBalance' ? 'opening' : 'closing', group: read('balanceGroupName') || read('accountTypeExpression') || '' };
  return dbaFlag(read('dimension')) ? { dimension: true } : null;
}

/** Whether an expression counts a balance. */
export const dcAsksBalance = (roles, expr) => [...JSON.stringify(expr || null).matchAll(/"name":"([^"]+)"/g)].some((q) => (roles.get(q[1].toLowerCase()) || {}).balance);

const dbaName = (mark) => String(mark).replace(/ (иерархия|hierarchy)$/, ''), dbaKey = (v) => { try { return v === undefined || v === null ? '' : dcKey(v); } catch { return '?'; } };

/**
 * The balances of the records of a report: roles — Map(field in lower case -> role), rows — the records, field(row, name) — a value.
 * of(name, list, sides) gives the values an aggregate over the field counts, null — those of the records themselves;
 * sides — [[marks, list]], the fields a group is known by on each side and its records.
 */
export function dcBalances(roles, rows, field) {
  const has = (l) => rows.some((r) => r.has(l));
  const periods = [...roles].filter(([l, r]) => r.period && has(l)).sort((a, b) => b[1].period - a[1].period).map(([l]) => l);
  const balances = [...roles].filter(([l, r]) => r.balance && has(l));
  if (!periods.length || !balances.length) return { of: () => null, absent: () => [] };
  const dims = [...roles].filter(([l, r]) => r.dimension && has(l)).map(([l]) => l), keys = new Map();
  const key = (row, l) => { let own = keys.get(row); if (!own) keys.set(row, own = new Map()); if (!own.has(l)) own.set(l, dbaKey(field(row, l))); return own.get(l); };
  // The records in their time: dates as they are, a document as it comes first in the data.
  const met = new Map(), rank = (row, l) => { const k = key(row, l); if (!met.has(l)) met.set(l, new Map()); if (!met.get(l).has(k)) met.get(l).set(k, met.get(l).size); return met.get(l).get(k); };
  const time = new Map(rows.map((r) => [r, periods.map((l) => { const v = field(r, l); return !v || v.k === 'null' || v.k === 'undef' ? '' : v.k === 'date' ? v.v.padEnd(14, '0') : rank(r, l); })]));
  const before = (a, b) => { const x = time.get(a), y = time.get(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return typeof x[i] === typeof y[i] ? (x[i] < y[i] ? -1 : 1) : x[i] === '' ? -1 : 1; return 0; };
  const line = rows.slice().sort(before), at = new Map(line.map((r, i) => [r, i]));
  const pair = (role, side) => (balances.find(([, r]) => r.group === role.group && r.balance === side) || [])[0];
  const setOf = (row) => dims.map((l) => key(row, l)).join('\u0001');
  const edge = (list, last) => { let best = list[0]; for (const r of list) { const c = before(r, best); if (last ? c > 0 : c < 0) best = r; } return best; };
  const parts = (list) => { const out = new Map(); for (const r of list) { const k = setOf(r); if (!out.has(k)) out.set(k, []); out.get(k).push(r); } return out; };
  const found = new Map();
  /** What a place of the report is: its records and those of the same sets in other periods; null — the place is not known. */
  const placeOf = (list, sides) => {
    const same = [], when = [];
    for (const [marks, own] of sides || []) {
      const one = own.length ? own[0] : own.lead;
      if (!one) { if (marks.length) return null; continue; }
      for (const l of new Set(marks.map(dbaName))) {
        if (/^(системныеполя|systemfields)\./.test(l)) continue;
        const k = key(one, l), role = roles.get(l);
        if (own.length && own.some((r) => key(r, l) !== k)) return null;
        (role && role.period ? when : same).push([l, k]);
      }
    }
    const name = JSON.stringify([same, when]);
    if (!found.has(name)) {
      const all = line.filter((r) => same.every(([l, k]) => key(r, l) === k)), era = when.length ? line.filter((r) => when.every(([l, k]) => key(r, l) === k)) : all, inside = new Set(era);
      found.set(name, { all, when, from: era.length ? at.get(era[0]) : -1, mine: all.filter((r) => inside.has(r)) });
    }
    const p = found.get(name);
    return p.from < 0 || p.mine.length !== list.length || list.some((r) => !at.has(r)) ? null : p;
  };
  const valuesOf = (l, list, sides) => {
    const role = roles.get(l), last = role.balance === 'closing', place = placeOf(list, sides);
    if (!place) return [...parts(list).values()].map((own) => field(edge(own, last), l));
    return [...parts(place.all).values()].map((own) => {
      const here = own.filter((r) => place.when.every(([w, k]) => key(r, w) === k));
      if (here.length) return field(edge(here, last), l);
      const past = own.filter((r) => at.get(r) < place.from), side = past.length ? 'closing' : 'opening', name = pair(role, side);
      return name ? field(edge(past.length ? past : own, past.length > 0), name) : { k: 'null' };
    });
  };
  return {
    of(name, list, sides) { const l = name.toLowerCase(), role = roles.get(l); return role && role.balance && has(l) ? valuesOf(l, list, sides) : null; },
    /** The groups by the fields `by` a period has no records of, with a balance nevertheless: a record of each. */
    absent(by, list, sides) {
      if (!dims.length || by.some((l) => (roles.get(l) || {}).period)) return [];
      const place = placeOf(list, sides);
      if (!place || !place.when.length) return [];
      const name = (r) => by.map((l) => key(r, l)).join('\u0001'), mine = new Set(list.map(name)), rest = new Map();
      for (const r of place.all) { const k = name(r); if (mine.has(k)) continue; if (!rest.has(k)) rest.set(k, []); rest.get(k).push(r); }
      const some = (own) => [...parts(own).values()].some((q) => { const past = q.filter((r) => at.get(r) < place.from), one = edge(past.length ? past : q, past.length > 0); return balances.some(([l, r]) => r.balance === (past.length ? 'closing' : 'opening') && (() => { const v = field(one, l); return v && v.k === 'num' && Number(v.v) !== 0; })()); });
      return [...rest.values()].filter(some).map((own) => own[own.length - 1]);
    },
  };
}
